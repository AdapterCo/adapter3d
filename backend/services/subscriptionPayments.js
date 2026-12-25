// Efeitos de um pagamento na conta: liberar mês, desfazer mês, trocar de forma
// de pagamento. Usado pelo webhook e pelas telas de pagamento.
const User = require('../models/User');
const mp = require('./mercadopago');
const { subscriptionState, hasLiveSubscription, endOfDayPlusMonths, todayInBrazil, normalizeTier } = require('../utils/plans');

const MAX_PAYMENTS_KEPT = 24;

const plainPayments = (user) => (user.subscription?.payments || []).map(p => (p.toObject ? p.toObject() : { ...p }));

// Fim do período coberto pelos pagamentos que não foram estornados.
function coverageFrom(payments) {
  const valid = payments.filter(p => !p.revokedAt && p.coveredUntil);
  return valid.length ? new Date(Math.max(...valid.map(p => new Date(p.coveredUntil).getTime()))) : null;
}

const chargeDateOf = (pay) => todayInBrazil(new Date(pay.date_approved || pay.date_created || Date.now()));

// Muda a assinatura sem perder gravações simultâneas (webhook e tela, ou dois
// pagamentos juntos): lê, calcula e só grava se ninguém gravou no meio; senão
// refaz com os dados novos. `compute` devolve os campos do $set, ou null se não
// há o que mudar. Retorna true se gravou.
async function changeSubscription(_id, compute) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const user = await User.findOne({ _id }).select('id profileType signupSource subscription');
    const set = user && compute(user);
    if (!set) return false;
    const rev = user.subscription.rev || 0;
    const res = await User.updateOne(
      { _id, 'subscription.rev': rev || { $in: [0, null] } }, // null: conta anterior ao campo
      { $set: { ...set, 'subscription.rev': rev + 1 } }
    );
    if (res.modifiedCount) return true;
  }
  throw new Error(`assinatura da conta ${_id} em uso por outra gravação`);
}

// Dia em que começa o mês de um pagamento novo. Quem paga antes de vencer (ou
// paga duas vezes) não perde dias; quem paga na tolerância conta do vencimento.
function monthStart(user, chargeDate) {
  const until = user.subscription.activeUntil;
  if (!until) return chargeDate;
  const untilDay = todayInBrazil(new Date(until));
  return untilDay >= chargeDate || subscriptionState(user).graceUntil ? untilDay : chargeDate;
}

// Registra um pagamento aprovado e libera 1 mês. Idempotente: o mesmo
// pagamento nunca libera dois meses. `minTier`: sobe o plano se for menor.
async function creditPayment(user, { paymentId, invoiceId = '', chargeDate, minTier = 0, set: extra = {} }) {
  await changeSubscription(user._id, (fresh) => {
    const payments = plainPayments(fresh);
    if (payments.some(p => p.paymentId === paymentId)) return null;
    payments.push({ paymentId, invoiceId, chargeDate, coveredUntil: endOfDayPlusMonths(monthStart(fresh, chargeDate), 1), revokedAt: null, revokeReason: '' });
    const kept = payments.slice(-MAX_PAYMENTS_KEPT);
    const fromPayments = coverageFrom(kept);
    const current = fresh.subscription.activeUntil;
    const set = {
      'subscription.payments': kept,
      'subscription.activeUntil': current && fromPayments && current > fromPayments ? current : fromPayments,
      'subscription.status': fresh.subscription.status === 'canceled' ? 'canceled' : 'active',
      'subscription.invoiceUrl': '',
      'subscription.cardFailedAt': null,
      'subscription.pausedAt': null
    };
    // Plano maior escolhido na assinatura: passa a valer com o pagamento aprovado.
    if (fresh.subscription.pendingTier) {
      set['subscription.tier'] = fresh.subscription.pendingTier;
      set['subscription.pendingTier'] = null;
    }
    if (minTier > normalizeTier(set['subscription.tier'] || fresh.subscription.tier)) set['subscription.tier'] = minTier;
    return { ...set, ...extra };
  });
}

// Desfaz o mês de um pagamento estornado. Os meses pagos depois dele, que
// começavam no fim deste, recuam para ocupar o lugar.
function withoutPayment(payments, paymentId, reason, at) {
  const entry = payments.find(p => p.paymentId === paymentId);
  const time = (p) => new Date(p.coveredUntil).getTime();
  entry.revokedAt = at;
  entry.revokeReason = reason;
  const valid = payments.filter(p => !p.revokedAt && p.coveredUntil).sort((x, y) => time(x) - time(y));
  let end = coverageFrom(valid.filter(p => time(p) <= time(entry)));
  for (const p of valid.filter(v => time(v) > time(entry))) {
    const endDay = end ? todayInBrazil(end) : '';
    p.coveredUntil = endOfDayPlusMonths(endDay > p.chargeDate ? endDay : p.chargeDate, 1);
    end = p.coveredUntil;
  }
  return payments;
}

// Cobrança mensal recusada: marca para o painel e o e-mail avisarem. Ignora
// aviso atrasado de assinatura trocada ou de mês que já foi pago de outro jeito.
async function markCardFailed(user, subscriptionId) {
  return changeSubscription(user._id, (fresh) => {
    const s = fresh.subscription;
    if (s.subscriptionId !== subscriptionId || s.status === 'canceled' || s.cardFailedAt) return null;
    if (s.activeUntil && s.activeUntil.getTime() - Date.now() > 2 * 24 * 60 * 60 * 1000) return null;
    return { 'subscription.cardFailedAt': new Date() };
  });
}

// Cancela a assinatura antiga no cartão (ex.: cartão recusado e o lojista
// resolveu pagar de outro jeito). Falha aqui não pode travar quem já pagou.
async function dropSubscription(user) {
  if (!hasLiveSubscription(user)) return;
  try {
    await mp.cancelSubscription(user.subscription.subscriptionId);
  } catch (e) {
    console.error(`troca de pagamento: falha ao cancelar a assinatura ${user.subscription.subscriptionId} (conta ${user.id}); cancele no Mercado Pago:`, mp.errorMessage(e));
  }
}

// Mês pago pelo painel (Pix ou cartão). A renovação no cartão continua se está
// em dia, com o plano que ela cobra. Ao aumentar o plano ela é cancelada: seguiria
// cobrando o valor antigo (quem paga no cartão ganha outra, ver renewCard).
async function applyRenewal(user, tier, pay) {
  const paymentId = String(pay.id);
  if (plainPayments(user).some(p => p.paymentId === paymentId)) return;
  const state = subscriptionState(user);
  const upgrade = normalizeTier(tier) > normalizeTier(user.subscription.tier);
  const keepsCard = !upgrade && state.active && hasLiveSubscription(user) && !state.cardFailed;
  if (!keepsCard) await dropSubscription(user);
  await creditPayment(user, {
    paymentId,
    chargeDate: chargeDateOf(pay),
    set: {
      'subscription.status': 'active',
      'subscription.pendingTier': null,
      ...(keepsCard ? {} : { 'subscription.tier': normalizeTier(tier), 'subscription.subscriptionId': '' })
    }
  });
}

// Liga a renovação automática no cartão. A primeira cobrança cai na manhã do
// último dia já pago.
async function startCardRenewal(user, { token, reason, amount, backUrl }) {
  const until = new Date(user.subscription.activeUntil).getTime() - 15 * 60 * 60 * 1000; // 9h de Brasília
  const pre = await mp.createCardSubscription({
    token,
    reason,
    amount,
    backUrl,
    payerEmail: user.email,
    externalReference: user.id,
    startDate: new Date(Math.max(until, Date.now() + 10 * 60 * 1000))
  });
  await changeSubscription(user._id, () => ({
    'subscription.subscriptionId': pre.id,
    'subscription.status': 'active',
    'subscription.cardFailedAt': null,
    'subscription.pausedAt': null,
    ...(pre.payer_id ? { 'subscription.customerId': String(pre.payer_id) } : {})
  }));
}

module.exports = {
  plainPayments, hasLiveSubscription, coverageFrom, chargeDateOf,
  changeSubscription, creditPayment, withoutPayment, markCardFailed, dropSubscription, applyRenewal, startCardRenewal
};
