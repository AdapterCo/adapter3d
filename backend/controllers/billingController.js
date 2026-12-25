const User = require('../models/User');
const BillingEvent = require('../models/BillingEvent');
const mp = require('../services/mercadopago');
const { isPaidType, subscriptionState, planPrice, planOptions, normalizeTier, productLimit } = require('../utils/plans');
const {
  plainPayments, hasLiveSubscription, coverageFrom, changeSubscription, creditPayment, withoutPayment, markCardFailed
} = require('../services/subscriptionPayments');
const { settlePayment, renewalWindowOpen, planReason } = require('./checkoutController');

// GET /api/billing/prices — preços exibidos na página de assinatura.
// menu/storefront: preço do plano básico (formato antigo, mantido para páginas
// ainda abertas com o frontend anterior). plans: todos os planos à venda.
exports.prices = (req, res) => {
  res.json({
    menu: planPrice('menu'),
    storefront: planPrice('storefront'),
    plans: { menu: planOptions('menu'), storefront: planOptions('storefront') },
    available: mp.isConfigured(),
    publicKey: mp.publicKey() // formulário de cartão; vazia = só Pix
  });
};

// GET /api/billing/me — situação da assinatura do lojista logado.
exports.me = async (req, res) => {
  try {
    const user = await User.findOne({ id: req.user.id }).select('profileType signupSource subscription shipping slug products._id');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado' });
    const state = subscriptionState(user);
    // Cartão recusado ou mês vencido: precisa pagar de novo, com Pix ou cartão.
    const hasSubscription = state.active && hasLiveSubscription(user) && !state.cardFailed;

    res.json({
      ...state,
      price: isPaidType(user.profileType) ? planPrice(user.profileType, productLimit(user)) : null,
      tier: productLimit(user),
      pendingTier: user.subscription?.pendingTier || null,
      productCount: (user.products || []).length,
      plans: isPaidType(user.profileType) ? planOptions(user.profileType) : [],
      hasSubscription,
      canCancel: hasLiveSubscription(user), // também com o cartão recusado
      canPay: isPaidType(user.profileType) && !hasSubscription && mp.isConfigured(),
      canPayPix: isPaidType(user.profileType) && !hasSubscription && renewalWindowOpen(state),
      publicKey: mp.publicKey(),
      shipping: {
        status: user.shipping?.status || 'none',
        city: user.shipping?.city || '',
        state: user.shipping?.state || '',
        sentAt: user.shipping?.sentAt || null
      }
    });
  } catch (error) {
    console.error('billing me error:', error);
    res.status(500).json({ message: 'Erro no servidor' });
  }
};

// POST /api/billing/plan { tier } — muda o plano (quantidade de produtos).
// Com assinatura ativa, o novo valor vale a partir da próxima cobrança no
// Mercado Pago; o novo limite de produtos vale na hora. Para descer de plano,
// os produtos já precisam caber no novo limite.
exports.changePlan = async (req, res) => {
  try {
    const user = await User.findOne({ id: req.user.id }).select('profileType slug subscription products._id');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado' });
    if (!isPaidType(user.profileType)) return res.status(400).json({ message: 'Este tipo de perfil não tem planos.' });
    const tier = Number(req.body?.tier);
    const price = planPrice(user.profileType, tier);
    if (normalizeTier(tier) !== tier || price === null) return res.status(400).json({ message: 'Plano indisponível.' });
    if (tier === productLimit(user)) return res.status(400).json({ message: 'Você já está neste plano.' });
    const count = (user.products || []).length;
    if (count > tier) {
      return res.status(400).json({ message: `Você tem ${count} produtos. Remova ${count - tier} para mudar para o plano de até ${tier}.` });
    }

    const subId = user.subscription?.subscriptionId;
    const live = Boolean(subId) && user.subscription.status !== 'canceled';
    // Sem assinatura ativa no Mercado Pago (conta antiga, cortesia ou cancelada)
    // não há cobrança para atualizar: subir de plano aqui liberaria mais
    // produtos de graça. Só pode descer; para subir, precisa assinar.
    if (!live && tier > productLimit(user)) {
      return res.status(400).json({ message: 'Para aumentar o plano é preciso ter uma assinatura ativa. Assine pela aba Plano e escolha a quantidade de produtos.' });
    }
    if (live) {
      if (!mp.isConfigured()) return res.status(503).json({ message: 'Troca de plano indisponível no momento.' });
      await mp.updateSubscriptionAmount(subId, { amount: price, reason: planReason(user.slug, tier) });
    }
    await User.updateOne({ _id: user._id }, { $set: { 'subscription.tier': tier, 'subscription.pendingTier': null } });
    const brl = price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    res.json({
      tier,
      price,
      message: live
        ? `Plano alterado para até ${tier} produtos. As próximas cobranças serão de ${brl}/mês.`
        : `Plano alterado para até ${tier} produtos (${brl}/mês).`
    });
  } catch (err) {
    console.error('billing changePlan error:', mp.errorMessage(err));
    res.status(503).json({ message: 'Não foi possível mudar o plano agora. Tente novamente.' });
  }
};

// POST /api/billing/cancel — cancela a renovação. Fica no ar até o fim do período pago.
exports.cancel = async (req, res) => {
  try {
    const user = await User.findOne({ id: req.user.id }).select('subscription profileType');
    if (!user?.subscription?.subscriptionId || user.subscription.status === 'canceled') {
      return res.status(400).json({ message: 'Não há assinatura ativa para cancelar.' });
    }
    await mp.cancelSubscription(user.subscription.subscriptionId);
    await changeSubscription(user._id, () => ({ 'subscription.status': 'canceled', 'subscription.invoiceUrl': '' }));
    const until = user.subscription.activeUntil;
    res.json({ message: until && until > new Date()
      ? `Assinatura cancelada. Seu perfil fica no ar até ${until.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`
      : 'Assinatura cancelada.' });
  } catch (err) {
    console.error('billing cancel error:', mp.errorMessage(err));
    res.status(503).json({ message: 'Não foi possível cancelar agora. Tente novamente.' });
  }
};

// Status de pagamento que desfazem o mês liberado: estorno e contestação.
const REVOKED_STATUSES = new Set(['refunded', 'charged_back']);
// Estorno ou contestação de um pagamento: desfaz o mês que ele liberou (o
// perfil sai do ar na hora, salvo se houver outro mês pago e não estornado),
// cancela a assinatura no Mercado Pago e registra a data para o /gestao.
async function revokePayment(paymentId, reason) {
  const user = await User.findOne({ 'subscription.payments.paymentId': paymentId }).select('id subscription');
  if (!user) {
    console.warn(`webhook: estorno/contestação do pagamento ${paymentId} sem assinatura correspondente`);
    return null;
  }
  const isRevoked = (u) => Boolean(plainPayments(u).find(p => p.paymentId === paymentId)?.revokedAt);
  if (isRevoked(user)) return user.id; // já desfeito antes

  // Sem novas cobranças depois de um estorno.
  if (user.subscription.subscriptionId && user.subscription.status !== 'canceled') {
    try {
      await mp.cancelSubscription(user.subscription.subscriptionId);
    } catch (e) {
      console.error(`estorno: falha ao cancelar assinatura ${user.subscription.subscriptionId} no Mercado Pago:`, mp.errorMessage(e));
    }
  }

  await changeSubscription(user._id, (fresh) => {
    if (isRevoked(fresh)) return null;
    const now = new Date();
    const payments = withoutPayment(plainPayments(fresh), paymentId, reason, now);
    const remaining = coverageFrom(payments);
    return {
      'subscription.payments': payments,
      // Sem outro mês pago válido: vencimento no passado = fora do ar imediatamente.
      'subscription.activeUntil': remaining && remaining > now ? remaining : new Date(now.getTime() - 1000),
      'subscription.status': 'canceled',
      'subscription.invoiceUrl': '',
      'subscription.refundedAt': now
    };
  });
  console.warn(`${reason === 'charged_back' ? 'Contestação' : 'Estorno'} do pagamento ${paymentId}: conta ${user.id} com assinatura cancelada`);
  return user.id;
}

// POST /api/billing/webhook — notificações do Mercado Pago.
// O Mercado Pago envia ?data.id=...&type=... e o corpo { type, action, data: { id } }.
// A notificação só diz "algo mudou": o estado real é sempre consultado na API.
exports.webhook = async (req, res) => {
  const dataId = String(req.query['data.id'] || req.body?.data?.id || '');
  const type = String(req.query.type || req.body?.type || req.query.topic || '');

  try {
    mp.validateWebhookSignature({ xSignature: req.get('x-signature'), xRequestId: req.get('x-request-id'), dataId });
  } catch (err) {
    console.warn(`webhook Mercado Pago: assinatura inválida (tipo ${type || '?'}, id ${dataId || '?'}):`, err.message);
    return res.status(401).json({ message: 'unauthorized' });
  }
  if (!dataId || !type) return res.json({ ok: true });

  // O Mercado Pago pode reenviar a mesma notificação.
  const eventId = `${type}:${dataId}:${req.body?.action || ''}:${req.get('x-request-id') || ''}`;

  try {
    if (await BillingEvent.exists({ _id: eventId })) return res.json({ ok: true, duplicate: true });

    let userId = null;
    if (type === 'subscription_authorized_payment') {
      // Cobrança mensal da assinatura.
      const inv = await mp.getAuthorizedPayment(dataId);
      const payStatus = inv?.payment?.status;
      if (payStatus === 'approved' && inv.preapproval_id) {
        const user = await User.findOne({ 'subscription.subscriptionId': inv.preapproval_id }).select('subscription id');
        if (user) {
          userId = user.id;
          const chargeDate = String(inv.debit_date || inv.date_created || new Date().toISOString()).slice(0, 10);
          await creditPayment(user, { paymentId: String(inv.payment.id), invoiceId: String(inv.id), chargeDate });
        } else {
          console.warn(`webhook: assinatura ${inv.preapproval_id} sem usuário correspondente`);
        }
      } else if (REVOKED_STATUSES.has(payStatus) && inv.payment?.id) {
        userId = await revokePayment(String(inv.payment.id), payStatus);
      } else if (payStatus === 'rejected' && inv.preapproval_id) {
        // Cartão recusado: o Mercado Pago ainda tenta de novo, mas o lojista já é avisado.
        const user = await User.findOne({ 'subscription.subscriptionId': inv.preapproval_id }).select('subscription id');
        if (user) {
          userId = user.id;
          await markCardFailed(user, inv.preapproval_id);
        }
      }
    } else if (type === 'payment') {
      // Pix ou cartão pagos dentro do site, e estornos. A aprovação das
      // mensalidades no cartão vem por subscription_authorized_payment.
      const pay = await mp.getPayment(dataId);
      if (REVOKED_STATUSES.has(pay?.status)) userId = await revokePayment(String(pay.id), pay.status);
      else userId = await settlePayment(pay);
    } else if (type === 'chargebacks' || type === 'topic_chargebacks_wh') {
      // Contestação aberta pelo cliente no cartão.
      const cb = await mp.getChargeback(dataId);
      if (cb?.payment_id) userId = await revokePayment(String(cb.payment_id), 'charged_back');
    } else if (type === 'subscription_preapproval') {
      // Mudança na assinatura (autorizada, pausada, cancelada).
      const pre = await mp.getSubscription(dataId);
      const user = pre?.id ? await User.findOne({ 'subscription.subscriptionId': pre.id }).select('id subscription') : null;
      if (user) {
        userId = user.id;
        const set = {};
        if (pre.payer_id) set['subscription.customerId'] = String(pre.payer_id);
        if (pre.status === 'cancelled') {
          set['subscription.status'] = 'canceled';
          set['subscription.invoiceUrl'] = '';
        } else if (pre.status === 'pending' && pre.init_point) {
          set['subscription.invoiceUrl'] = pre.init_point;
        }
        if (Object.keys(set).length) await User.updateOne({ _id: user._id }, { $set: set });
      }
    }

    // Registra só depois de processar: se algo falhar acima, o Mercado Pago reenvia.
    await BillingEvent.create({ _id: eventId, event: type, paymentId: dataId, userId })
      .catch(err => { if (err?.code !== 11000) throw err; });
    res.json({ ok: true });
  } catch (error) {
    // ID que não existe no Mercado Pago (ex.: notificação simulada no painel):
    // não há o que processar. Responde 200 para o Mercado Pago não reenviar.
    if (mp.isNotFound(error)) {
      console.warn(`webhook Mercado Pago: ${type} ${dataId} não encontrado na API (simulação?). Ignorado.`);
      return res.json({ ok: true, ignored: 'not_found' });
    }
    console.error(`billing webhook error (${type} ${dataId}):`, mp.errorMessage(error));
    res.status(500).json({ message: 'error' });
  }
};
