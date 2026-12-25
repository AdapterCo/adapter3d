// Efeitos de um pagamento na conta: liberar mês, desfazer mês, trocar de forma
// de pagamento. Usado pelo webhook e pelas telas de pagamento.
const User = require('../models/User');
const mp = require('./mercadopago');
const { subscriptionState, endOfDayPlusMonths, todayInBrazil, normalizeTier } = require('../utils/plans');

const MAX_PAYMENTS_KEPT = 24;

const plainPayments = (user) => (user.subscription?.payments || []).map(p => (p.toObject ? p.toObject() : { ...p }));

// Assinatura no cartão que ainda gera cobranças no Mercado Pago.
const hasLiveSubscription = (user) => Boolean(user.subscription?.subscriptionId) && user.subscription.status !== 'canceled';

// Fim do período coberto pelos pagamentos que não foram estornados.
function coverageFrom(payments) {
  const valid = payments.filter(p => !p.revokedAt && p.coveredUntil);
  return valid.length ? new Date(Math.max(...valid.map(p => new Date(p.coveredUntil).getTime()))) : null;
}

const chargeDateOf = (pay) => todayInBrazil(new Date(pay.date_approved || pay.date_created || Date.now()));

// Registra um pagamento aprovado e libera 1 mês. O mês conta a partir de
// `from` (AAAA-MM-DD; padrão: a data da cobrança). Idempotente: o mesmo
// pagamento nunca libera dois meses.
async function creditPayment(user, { paymentId, invoiceId = '', chargeDate, from = chargeDate, set: extra = {} }) {
  const payments = plainPayments(user);
  if (payments.some(p => p.paymentId === paymentId)) return;
  payments.push({ paymentId, invoiceId, chargeDate, coveredUntil: endOfDayPlusMonths(from, 1), revokedAt: null, revokeReason: '' });
  const kept = payments.slice(-MAX_PAYMENTS_KEPT);
  const fromPayments = coverageFrom(kept);
  const current = user.subscription.activeUntil;
  const activeUntil = current && fromPayments && current > fromPayments ? current : fromPayments;
  const set = {
    'subscription.payments': kept,
    'subscription.activeUntil': activeUntil,
    'subscription.status': user.subscription.status === 'canceled' ? 'canceled' : 'active',
    'subscription.invoiceUrl': ''
  };
  // Plano maior escolhido na assinatura: passa a valer com o pagamento aprovado.
  if (user.subscription.pendingTier) {
    set['subscription.tier'] = user.subscription.pendingTier;
    set['subscription.pendingTier'] = null;
  }
  await User.updateOne(
    { _id: user._id, 'subscription.payments.paymentId': { $ne: paymentId } },
    { $set: { ...set, ...extra } }
  );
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

// Mês pago pelo painel (Pix ou cartão). Quem paga antes de vencer não perde
// dias: o novo mês começa quando o atual termina.
async function applyRenewal(user, tier, pay) {
  const paymentId = String(pay.id);
  if (plainPayments(user).some(p => p.paymentId === paymentId)) return;
  const state = subscriptionState(user);
  const chargeDate = chargeDateOf(pay);
  const keepsCard = state.active && hasLiveSubscription(user);
  if (!keepsCard) await dropSubscription(user);
  await creditPayment(user, {
    paymentId,
    chargeDate,
    from: state.active && state.activeUntil ? todayInBrazil(state.activeUntil) : chargeDate,
    set: {
      'subscription.status': 'active',
      'subscription.tier': normalizeTier(tier),
      'subscription.pendingTier': null,
      ...(keepsCard ? {} : { 'subscription.subscriptionId': '' })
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
  await User.updateOne({ _id: user._id }, {
    $set: {
      'subscription.subscriptionId': pre.id,
      'subscription.status': 'active',
      ...(pre.payer_id ? { 'subscription.customerId': String(pre.payer_id) } : {})
    }
  });
}

module.exports = {
  plainPayments, hasLiveSubscription, coverageFrom, chargeDateOf,
  creditPayment, dropSubscription, applyRenewal, startCardRenewal
};
