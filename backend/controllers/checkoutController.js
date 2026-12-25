// Pagamento dentro do site: Pix (QR Code) e cartão, sem redirecionar.
//
// Cadastro novo: os dados ficam em PendingSignup e a conta só é criada quando
// o pagamento é aprovado. Quem confirma é sempre a API do Mercado Pago, nunca
// o navegador: tanto o webhook quanto a tela que aguarda o Pix consultam o
// pagamento e passam por settlePayment, que é idempotente.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const PendingSignup = require('../models/PendingSignup');
const mp = require('../services/mercadopago');
const mailer = require('../services/mailer');
const {
  creditPayment, applyRenewal, startCardRenewal, dropSubscription, hasLiveSubscription, chargeDateOf
} = require('../services/subscriptionPayments');
const { isPaidType, subscriptionState, endOfDayPlusMonths, planPrice, normalizeTier, productLimit } = require('../utils/plans');
const {
  MIN_PASSWORD_LENGTH, EMAIL_COLLATION, normalizeEmail, isValidEmail, onlyDigits, isValidCpfCnpj,
  normalizeSlug, isValidSlug, normalizeBrPhone, validateShipping
} = require('../utils/validation');
const { slugTakenByTag } = require('../utils/tagSlug');

const HOUR = 60 * 60 * 1000;
const PIX_VALID_MS = HOUR;            // o QR Code vale 1 hora
const PENDING_TTL_MS = 24 * HOUR;     // cadastro sem pagamento some em 1 dia
const REVIEW_TTL_MS = 7 * 24 * HOUR;  // cartão em análise (e validade do token)
const CLAIM_MS = 60 * 1000;
const PIX_RENEW_DAYS = 10;            // renovação por Pix abre 10 dias antes

const signToken = (user) => jwt.sign({ user: { id: user.id, slug: user.slug, v: user.tokenVersion || 0 } }, process.env.JWT_SECRET, { expiresIn: '7d' });
const publicUser = (u) => ({ id: u.id, slug: u.slug, email: u.email, name: u.name, profileType: u.profileType });
const appUrl = () => (process.env.APP_URL || '').replace(/\/$/, '');
const fail = (status, message) => Object.assign(new Error(message), { httpStatus: status });

// Descrição que o cliente vê no Mercado Pago. O limite da API é 60 caracteres
// (acima disso a assinatura é recusada): com o maior link (32) e o plano de 100
// dá exatamente 60. O corte cobre links antigos fora do padrão.
const MAX_REASON = 60;
const planReason = (slug, tier) => `Adapter Cards (${tier} itens) - ${slug}`.slice(0, MAX_REASON);

// 503 e não 502: o Cloudflare troca a resposta 502 por uma página própria e o
// cliente ficaria sem a mensagem.
function sendError(res, err, context) {
  if (err.httpStatus) return res.status(err.httpStatus).json({ message: err.message });
  console.error(`${context}:`, mp.errorMessage(err));
  return res.status(503).json({ message: 'Não foi possível falar com o Mercado Pago agora. Tente novamente em instantes.' });
}

// ---------- validação ----------

async function readSignup(b) {
  if (!isPaidType(b.profileType)) throw fail(400, 'Escolha cardápio ou vitrine.');
  if (b.acceptTerms !== true) throw fail(400, 'É preciso aceitar os Termos de Uso e a Política de Privacidade.');

  const profileType = b.profileType;
  const name = String(b.name || '').trim().slice(0, 80);
  const email = normalizeEmail(b.email);
  const slug = normalizeSlug(b.slug);
  const phone = normalizeBrPhone(b.phone);
  const password = typeof b.password === 'string' ? b.password : '';
  const shipping = validateShipping(b.shipping);
  const tier = normalizeTier(b.tier);
  const amount = planPrice(profileType, tier);

  if (!name) throw fail(400, 'Informe o nome do estabelecimento.');
  if (!isValidEmail(email)) throw fail(400, 'E-mail inválido.');
  if (password.length < MIN_PASSWORD_LENGTH) throw fail(400, `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  if (!isValidSlug(slug)) throw fail(400, 'Link inválido. Use de 3 a 32 letras minúsculas, números ou hífen.');
  if (!phone) throw fail(400, 'WhatsApp inválido. Informe com DDD.');
  if (shipping.error) throw fail(400, shipping.error);
  if (amount === null) throw fail(400, 'Plano indisponível. Escolha outro.');

  // Link antes do e-mail: com um link já usado (são públicos), a resposta não
  // pode servir para testar de graça se um e-mail tem conta.
  if (await User.findOne({ $or: [{ slug }, { previousSlugs: slug }] }).select('_id') || await slugTakenByTag(slug)) {
    throw fail(400, 'Este link já está em uso. Escolha outro.');
  }
  if (await User.findOne({ email }).collation(EMAIL_COLLATION).select('_id')) {
    throw fail(400, 'Este e-mail já está em uso.');
  }
  return {
    amount,
    data: {
      profileType, name, email, slug, phone, tier,
      shipping: shipping.value,
      password: await bcrypt.hash(password, await bcrypt.genSalt(10)),
      termsAcceptedAt: new Date()
    }
  };
}

const isToken = (v) => typeof v === 'string' && /^[\w-]{8,128}$/.test(v);

function readCard(c) {
  const doc = onlyDigits(c?.document);
  if (!isToken(c?.token) || !isToken(c?.recurringToken)
    || typeof c.paymentMethodId !== 'string' || !/^\w{2,30}$/.test(c.paymentMethodId)) {
    throw fail(400, 'Confira os dados do cartão.');
  }
  if (!isValidCpfCnpj(doc)) throw fail(400, 'CPF ou CNPJ do titular inválido.');
  return {
    token: c.token,
    recurringToken: c.recurringToken,
    paymentMethodId: c.paymentMethodId,
    issuerId: /^\d{1,10}$/.test(String(c.issuerId || '')) ? String(c.issuerId) : '',
    deviceId: typeof c.deviceId === 'string' ? c.deviceId.slice(0, 200) : '',
    identification: { type: doc.length === 14 ? 'CNPJ' : 'CPF', number: doc } // repassado, nunca guardado
  };
}

const REJECTED = {
  cc_rejected_insufficient_amount: 'Cartão sem limite disponível. Use outro cartão ou pague com Pix.',
  cc_rejected_bad_filled_card_number: 'Número do cartão incorreto. Confira e tente de novo.',
  cc_rejected_bad_filled_date: 'Validade do cartão incorreta. Confira e tente de novo.',
  cc_rejected_bad_filled_security_code: 'Código de segurança incorreto. Confira e tente de novo.',
  cc_rejected_bad_filled_other: 'Dados do cartão incorretos. Confira e tente de novo.',
  cc_rejected_call_for_authorize: 'O banco pediu autorização. Ligue para o banco para liberar a compra ou pague com Pix.',
  cc_rejected_card_disabled: 'Cartão desativado. Ative com o banco ou use outro cartão.',
  cc_rejected_duplicated_payment: 'Você já fez um pagamento igual há pouco. Aguarde a confirmação antes de tentar de novo.'
};
const rejectedMessage = (pay) => REJECTED[pay.status_detail] || 'Pagamento recusado pelo cartão. Use outro cartão ou pague com Pix.';

const IN_REVIEW = new Set(['in_process', 'pending', 'authorized']);

const pixView = (pay, expiresAt) => {
  const t = pay.point_of_interaction?.transaction_data || {};
  if (!t.qr_code) throw new Error(`Pix ${pay.id} criado sem QR Code`);
  return { qrCode: t.qr_code, qrCodeBase64: t.qr_code_base64 || '', expiresAt };
};

// Cobra o cartão. `declined` = não houve cobrança, pode tentar de novo.
// Falha de rede não entra aqui: o pagamento pode ter saído, e o webhook resolve.
async function chargeCard(params) {
  let pay;
  try {
    pay = await mp.createCardPayment(params);
  } catch (err) {
    if (err?.status >= 400 && err.status < 500) {
      console.error('cartão recusado pela API do Mercado Pago:', mp.errorMessage(err));
      throw Object.assign(fail(400, 'Não foi possível usar este cartão. Confira os dados, use outro ou pague com Pix.'), { declined: true });
    }
    throw fail(503, 'O Mercado Pago demorou a responder. Aguarde alguns minutos e confira seu e-mail antes de tentar de novo, para não pagar duas vezes.');
  }
  if (pay.status !== 'approved' && !IN_REVIEW.has(pay.status)) {
    throw Object.assign(fail(400, rejectedMessage(pay)), { declined: true });
  }
  return pay;
}

// ---------- criação da conta ----------

async function createAccount(p, pay) {
  const d = p.data;
  const paymentId = String(pay.id);
  const chargeDate = chargeDateOf(pay);
  const base = {
    email: d.email,
    password: d.password,
    name: d.name,
    profileType: d.profileType,
    whatsapp: d.phone,
    signupSource: 'subscription',
    termsAcceptedAt: d.termsAcceptedAt,
    shipping: { ...d.shipping, status: 'pending' },
    subscription: {
      status: 'active',
      tier: d.tier,
      activeUntil: endOfDayPlusMonths(chargeDate, 1),
      payments: [{ paymentId, invoiceId: '', chargeDate, coveredUntil: endOfDayPlusMonths(chargeDate, 1) }]
    }
  };
  for (let attempt = 0; ; attempt++) {
    const existing = await User.findOne({ email: d.email }).collation(EMAIL_COLLATION);
    if (existing) {
      // O e-mail ganhou conta entre o QR Code e o pagamento. O dinheiro entrou:
      // credita o mês lá, mas não entrega login a este navegador.
      // Marca antes de creditar: se cair aqui, a retomada continua sabendo disso.
      await PendingSignup.updateOne({ _id: p._id }, { $set: { merged: true } });
      if (isPaidType(existing.profileType)) await creditPayment(existing, { paymentId, chargeDate, minTier: d.tier });
      else console.error(`pagamento ${paymentId}: e-mail já tem conta sem mensalidade (${existing.id}). Estorne no Mercado Pago.`);
      return { user: existing, merged: true };
    }
    // Link tomado nesse meio-tempo: mantém o nome e acrescenta um sufixo.
    const taken = attempt > 0
      || await User.findOne({ $or: [{ slug: d.slug }, { previousSlugs: d.slug }] }).select('_id')
      || await slugTakenByTag(d.slug);
    const slug = taken ? `${d.slug.slice(0, 27)}-${crypto.randomBytes(2).toString('hex')}` : d.slug;
    try {
      // Conta sem tag: ID próprio (a tag física é vinculada depois, no /gestao).
      const user = await User.create({ ...base, id: `u-${crypto.randomBytes(5).toString('hex')}`, slug });
      return { user, merged: false };
    } catch (err) {
      if (err?.code !== 11000 || attempt >= 3) throw err;
    }
  }
}

function sendWelcome(user) {
  const url = `${appUrl()}/admin`;
  mailer.sendInBackground({
    to: user.email,
    subject: 'Pagamento confirmado: sua conta está no ar',
    text: `Olá! Recebemos o pagamento de ${user.name}.\n\nSeu link: ${appUrl()}/${user.slug}\nSeu painel: ${url}\n\nEntre com o e-mail e a senha do cadastro para montar seu perfil.`
  }, `boas-vindas de ${user.id}`);
}

// Transforma o cadastro pago em conta. Webhook e tela podem chegar juntos: só
// um reserva o registro; se ele cair no meio, outro assume depois de 1 minuto.
async function finalizeSignup(pendingId, pay) {
  const paymentId = String(pay.id);
  const p = await PendingSignup.findOneAndUpdate(
    { _id: pendingId, $or: [{ state: 'waiting' }, { state: 'processing', claimedAt: { $lt: new Date(Date.now() - CLAIM_MS) } }] },
    { $set: { state: 'processing', claimedAt: new Date(), paymentId } },
    { returnDocument: 'after' }
  );
  if (!p) {
    // Outro processo está criando a conta. Erro de propósito: se ele cair, o
    // reenvio do webhook (ou a próxima consulta da tela) termina o serviço.
    if (await PendingSignup.exists({ _id: pendingId, state: 'processing' })) throw new Error(`cadastro ${pendingId} em processamento`);
    if (!await PendingSignup.exists({ _id: pendingId }) && !await User.exists({ 'subscription.payments.paymentId': paymentId })) {
      console.error(`pagamento ${paymentId} aprovado sem cadastro correspondente (${pendingId}). Confira no Mercado Pago.`);
    }
    return null;
  }
  try {
    if (!(Number(pay.transaction_amount) >= p.amount - 0.005)) throw new Error(`pagamento ${paymentId} com valor menor que o do plano`);
    const already = await User.findOne({ 'subscription.payments.paymentId': paymentId });
    const { user, merged } = already ? { user: already, merged: p.merged } : await createAccount(p, pay);
    if (!merged && !already) sendWelcome(user);
    if (!merged && p.recurringToken && !hasLiveSubscription(user)) {
      // Sem renovação automática a conta continua paga: o lojista religa no painel.
      await startCardRenewal(user, {
        token: p.recurringToken, amount: p.amount, reason: planReason(user.slug, p.data.tier), backUrl: `${appUrl()}/admin`
      }).catch(err => console.error(`renovação no cartão não ativada (conta ${user.id}):`, mp.errorMessage(err)));
    }
    await PendingSignup.updateOne({ _id: p._id }, {
      $set: { state: 'done', userId: user.id, merged, data: null, recurringToken: '', expiresAt: new Date(Date.now() + HOUR) }
    });
    return user;
  } catch (err) {
    await PendingSignup.updateOne({ _id: p._id }, { $set: { state: 'waiting' } }).catch(() => {});
    throw err;
  }
}

// Pix gerado antes de a conta ser excluída e pago depois: ninguém recebeu nada em
// troca, então o administrador precisa devolver.
function warnPaidWithoutAccount(pay, accountId) {
  const text = `O pagamento ${pay.id}, de R$ ${Number(pay.transaction_amount || 0).toFixed(2).replace('.', ',')}, foi aprovado para uma conta que não existe mais (${accountId}). Devolva o valor pelo Mercado Pago.`;
  console.error(text);
  const to = (process.env.ALERT_EMAIL || '').trim();
  if (to) mailer.sendInBackground({ to, subject: 'Pagamento recebido de uma conta excluída', text }, 'pagamento sem conta');
}

// Pagamento aprovado (webhook ou consulta da tela). external_reference:
//   signup:<cadastro>      primeiro mês de uma conta nova
//   renew:<conta>:<plano>  mês pago pelo painel
// Outros pagamentos da mesma conta do Mercado Pago são ignorados.
async function settlePayment(pay) {
  if (pay?.status !== 'approved') return null;
  const [kind, id, tier] = String(pay.external_reference || '').split(':');
  if (kind === 'signup' && id) return (await finalizeSignup(id, pay))?.id || null;
  if (kind === 'renew' && id) {
    const user = await User.findOne({ id });
    if (!user) {
      warnPaidWithoutAccount(pay, id);
      return null;
    }
    await applyRenewal(user, tier, pay);
    return user.id;
  }
  return null;
}
exports.settlePayment = settlePayment;

// POST /api/billing/checkout/check — confere o cadastro antes da tela de
// pagamento, para ninguém preencher o cartão e só então saber que o link existe.
// publicKey: identifica a loja no formulário de cartão do Mercado Pago; vazia = só Pix.
exports.signupCheck = async (req, res) => {
  try {
    if (!mp.isConfigured()) throw fail(503, 'Assinaturas indisponíveis no momento. Tente mais tarde.');
    const { amount } = await readSignup(req.body || {});
    res.json({ amount, publicKey: mp.publicKey() });
  } catch (err) {
    sendError(res, err, 'conferência do cadastro');
  }
};

async function openPending(method, signup, recurringToken = '') {
  return PendingSignup.create({
    _id: crypto.randomBytes(12).toString('hex'),
    key: crypto.randomBytes(24).toString('hex'),
    method,
    amount: signup.amount,
    data: signup.data,
    recurringToken,
    expiresAt: new Date(Date.now() + PENDING_TTL_MS)
  });
}

const accountView = (user) => ({ status: 'done', token: signToken(user), user: publicUser(user), autoRenew: hasLiveSubscription(user) });

// ---------- cadastro novo ----------

// POST /api/billing/checkout/pix
exports.signupPix = async (req, res) => {
  try {
    if (!mp.isConfigured()) throw fail(503, 'Assinaturas indisponíveis no momento. Tente mais tarde.');
    const signup = await readSignup(req.body || {});
    const p = await openPending('pix', signup);
    try {
      const expiresAt = new Date(Date.now() + PIX_VALID_MS);
      const pay = await mp.createPixPayment({
        amount: p.amount,
        description: planReason(signup.data.slug, signup.data.tier),
        payerEmail: signup.data.email,
        externalReference: `signup:${p._id}`,
        expiresAt,
        idempotencyKey: p._id
      });
      const pix = pixView(pay, expiresAt);
      await PendingSignup.updateOne({ _id: p._id }, { $set: { paymentId: String(pay.id) } });
      res.status(201).json({ checkoutId: p._id, key: p.key, amount: p.amount, pix });
    } catch (err) {
      await PendingSignup.deleteOne({ _id: p._id }).catch(() => {}); // ninguém viu o QR Code
      throw err;
    }
  } catch (err) {
    sendError(res, err, 'cadastro com Pix');
  }
};

// POST /api/billing/checkout/card
exports.signupCard = async (req, res) => {
  try {
    if (!mp.isConfigured() || !mp.publicKey()) throw fail(503, 'Pagamento com cartão indisponível no momento. Use o Pix.');
    const card = readCard(req.body?.card);
    const signup = await readSignup(req.body || {});
    const p = await openPending('card', signup, card.recurringToken);
    let pay;
    try {
      pay = await chargeCard({
        amount: p.amount,
        description: planReason(signup.data.slug, signup.data.tier),
        payerEmail: signup.data.email,
        externalReference: `signup:${p._id}`,
        card,
        idempotencyKey: p._id
      });
    } catch (err) {
      if (err.declined) await PendingSignup.deleteOne({ _id: p._id }).catch(() => {});
      throw err;
    }
    if (pay.status === 'approved') {
      // Se algo falhar aqui o cartão já foi cobrado: a tela segue consultando.
      const user = await finalizeSignup(p._id, pay).catch(err => { console.error('cadastro com cartão:', err.message); return null; });
      const done = user && await PendingSignup.findOne({ _id: p._id }).select('merged').lean();
      if (user && !done?.merged) {
        return res.status(201).json(accountView(await User.findOne({ id: user.id })));
      }
    }
    await PendingSignup.updateOne({ _id: p._id, state: { $ne: 'done' } }, {
      $set: { paymentId: String(pay.id), expiresAt: new Date(Date.now() + REVIEW_TTL_MS) }
    });
    res.status(202).json({ status: 'review', checkoutId: p._id, key: p.key });
  } catch (err) {
    sendError(res, err, 'cadastro com cartão');
  }
};

// POST /api/billing/checkout/:id/status { key } — a tela consulta até o
// pagamento cair. Não depende do webhook: pergunta direto ao Mercado Pago.
exports.signupStatus = async (req, res) => {
  try {
    const key = typeof req.body?.key === 'string' ? req.body.key : '';
    const find = () => PendingSignup.findOne({ _id: String(req.params.id), key });
    let p = key ? await find() : null;
    if (!p) return res.status(404).json({ status: 'expired', message: 'Este pagamento expirou. Gere um novo.' });
    let pay = null;
    if (p.state === 'waiting' && p.paymentId) {
      pay = await mp.getPayment(p.paymentId);
      await settlePayment(pay);
      p = await find();
    }
    if (p?.state === 'done') {
      if (p.merged) return res.json({ status: 'done', login: true });
      const user = await User.findOne({ id: p.userId });
      if (user) return res.json(accountView(user));
    }
    if (pay && (pay.status === 'cancelled' || pay.status === 'rejected')) {
      await PendingSignup.deleteOne({ _id: p._id, state: 'waiting' });
      return res.json({ status: pay.status === 'rejected' ? 'rejected' : 'expired', message: pay.status === 'rejected' ? rejectedMessage(pay) : 'O QR Code venceu. Gere um novo.' });
    }
    res.json({ status: 'waiting' });
  } catch (err) {
    sendError(res, err, 'consulta do cadastro');
  }
};

// ---------- pagamento pelo painel ----------

// Plano pedido: precisa estar à venda e caber nos produtos já cadastrados.
async function readRenewal(req) {
  const user = await User.findOne({ id: req.user.id });
  if (!user) throw fail(404, 'Usuário não encontrado');
  if (!isPaidType(user.profileType)) throw fail(400, 'Este tipo de perfil não tem mensalidade.');
  if (!mp.isConfigured()) throw fail(503, 'Pagamento indisponível no momento.');
  const current = productLimit(user);
  const tier = req.body?.tier === undefined ? current : Number(req.body.tier);
  const amount = planPrice(user.profileType, tier);
  if (normalizeTier(tier) !== tier || amount === null) throw fail(400, 'Plano indisponível.');
  const count = (user.products || []).length;
  if (count > tier) throw fail(400, `Você tem ${count} produtos. Remova ${count - tier} para assinar o plano de até ${tier}.`);
  const state = subscriptionState(user);
  const upgrade = tier > current;
  const renewsOnCard = state.active && hasLiveSubscription(user) && !state.cardFailed;
  if (renewsOnCard && !upgrade) throw fail(400, 'Sua assinatura já renova sozinha no cartão.');
  return { user, tier, amount, state, upgrade, renewsOnCard };
}

const renewalWindowOpen = (state) => !state.active || !state.activeUntil
  || state.activeUntil.getTime() - Date.now() <= PIX_RENEW_DAYS * 24 * HOUR;
exports.renewalWindowOpen = renewalWindowOpen;

// POST /api/billing/pix { tier? }
exports.renewPix = async (req, res) => {
  try {
    const { user, tier, amount, state, upgrade, renewsOnCard } = await readRenewal(req);
    if (renewsOnCard) throw fail(400, 'Seu plano renova no cartão. Para aumentar, pague com cartão: a renovação passa para o novo valor.');
    if (!upgrade && !renewalWindowOpen(state)) {
      throw fail(400, `Seu mês já está pago. A renovação por Pix abre ${PIX_RENEW_DAYS} dias antes do vencimento.`);
    }
    const expiresAt = new Date(Date.now() + PIX_VALID_MS);
    const pay = await mp.createPixPayment({
      amount,
      description: planReason(user.slug, tier),
      payerEmail: user.email,
      externalReference: `renew:${user.id}:${tier}`,
      expiresAt,
      idempotencyKey: crypto.randomUUID()
    });
    res.status(201).json({ paymentId: String(pay.id), amount, pix: pixView(pay, expiresAt) });
  } catch (err) {
    sendError(res, err, 'renovação com Pix');
  }
};

// GET /api/billing/pix/:paymentId
exports.renewStatus = async (req, res) => {
  try {
    if (!/^\d{1,20}$/.test(req.params.paymentId)) throw fail(404, 'Pagamento não encontrado.');
    const pay = await mp.getPayment(req.params.paymentId);
    // Só o dono consulta: o pagamento precisa ser desta conta.
    if (!String(pay?.external_reference || '').startsWith(`renew:${req.user.id}:`)) throw fail(404, 'Pagamento não encontrado.');
    if (pay.status === 'approved') {
      await settlePayment(pay);
      return res.json({ status: 'done' });
    }
    if (pay.status === 'cancelled' || pay.status === 'rejected') return res.json({ status: 'expired', message: 'O QR Code venceu. Gere um novo.' });
    res.json({ status: 'waiting' });
  } catch (err) {
    sendError(res, err, 'consulta da renovação');
  }
};

// POST /api/billing/card { tier?, card } — paga o mês, se preciso, e liga a
// renovação automática. Mês já pago (ex.: por Pix) não é cobrado de novo.
exports.renewCard = async (req, res) => {
  try {
    if (!mp.publicKey()) throw fail(503, 'Pagamento com cartão indisponível no momento. Use o Pix.');
    const card = readCard(req.body?.card);
    const { user, tier, amount, state, upgrade } = await readRenewal(req);

    if (upgrade || !state.active || !state.activeUntil || state.graceUntil) {
      const pay = await chargeCard({
        amount,
        description: planReason(user.slug, tier),
        payerEmail: user.email,
        externalReference: `renew:${user.id}:${tier}`,
        card,
        idempotencyKey: crypto.createHash('sha256').update(card.token).digest('hex')
      });
      if (pay.status !== 'approved') {
        return res.status(202).json({ status: 'review', message: 'O pagamento está em análise pelo cartão. Assim que for aprovado, seu plano é atualizado. Depois, volte aqui para ligar a renovação automática.' });
      }
      try {
        await settlePayment(pay);
      } catch (err) {
        // Cartão já cobrado: o webhook conclui. Não pode parecer que falhou.
        console.error(`pagamento ${pay.id} aprovado, falha ao atualizar a conta ${user.id}:`, err.message);
        return res.status(202).json({ status: 'review', message: 'Pagamento aprovado. Seu plano será atualizado em alguns minutos; não pague de novo.' });
      }
    } else {
      // Mês pago: some qualquer resto de assinatura antiga antes da nova.
      await dropSubscription(user);
      await User.updateOne({ _id: user._id }, { $set: { 'subscription.tier': tier } });
    }

    const fresh = await User.findOne({ _id: user._id });
    try {
      await startCardRenewal(fresh, {
        token: card.recurringToken, amount, reason: planReason(fresh.slug, tier), backUrl: `${appUrl()}/admin`
      });
    } catch (err) {
      console.error(`renovação no cartão não ativada (conta ${user.id}):`, mp.errorMessage(err));
      return res.json({ status: 'done', autoRenew: false, message: 'Seu perfil está pago, mas a renovação automática não foi ativada. Tente cadastrar o cartão de novo; você não será cobrado duas vezes.' });
    }
    res.json({ status: 'done', autoRenew: true, message: 'Tudo certo! A renovação no cartão está ativa.' });
  } catch (err) {
    sendError(res, err, 'pagamento com cartão');
  }
};

exports.planReason = planReason;
