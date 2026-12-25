// Assinaturas mensais pelo Mercado Pago (API de preapproval, sem plano associado).
// Docs: https://www.mercadopago.com.br/developers/pt/docs/subscriptions
//
// O pagamento acontece dentro do site:
//   - Pix: pagamento avulso de um mês, com QR Code. O Mercado Pago não oferece
//     Pix automático em assinaturas, então o lojista gera um novo a cada mês.
//   - Cartão: o primeiro mês é cobrado na hora e uma assinatura (preapproval)
//     cobra os seguintes. Os dados do cartão vão do navegador direto para o
//     Mercado Pago; aqui só chegam tokens de uso único.
// Os avisos chegam pelo webhook: `payment`, `subscription_authorized_payment`
// (mensalidade no cartão) e `subscription_preapproval` (ex.: cancelamento).
//
// Variáveis:
//   MP_ACCESS_TOKEN     access token da aplicação (de teste ou de produção)
//   MP_PUBLIC_KEY       public key da mesma aplicação (formulário de cartão)
//   MP_WEBHOOK_SECRET   chave secreta do webhook (Suas integrações > Webhooks)

const { MercadoPagoConfig, PreApproval, Invoice, Payment, Chargeback, WebhookSignatureValidator } = require('mercadopago');

let client = null;
function getClient() {
  if (!process.env.MP_ACCESS_TOKEN) throw new Error('MP_ACCESS_TOKEN não configurado');
  if (!client) client = new MercadoPagoConfig({ accessToken: process.env.MP_ACCESS_TOKEN, options: { timeout: 20000 } });
  return client;
}

const isConfigured = () => Boolean(process.env.MP_ACCESS_TOKEN);

// Mensagem legível de um erro do SDK/API do Mercado Pago.
function errorMessage(err) {
  const cause = Array.isArray(err?.cause) ? err.cause.map(c => c?.description).filter(Boolean).join(' ') : '';
  return cause || err?.message || 'erro desconhecido';
}

// Sem a public key não há como capturar o cartão: só o Pix fica disponível.
// É a única chave que vai ao navegador, então só sai daqui se tiver o formato
// exato de public key. O access token (secreto) também começa com APP_USR-, e
// colado nesta variável por engano ele seria publicado.
const PUBLIC_KEY_FORMAT = /^(APP_USR|TEST)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const publicKey = () => {
  const key = (process.env.MP_PUBLIC_KEY || '').trim();
  return PUBLIC_KEY_FORMAT.test(key) ? key : '';
};

// Aviso no boot, sem mostrar o valor.
function warnPublicKey() {
  if ((process.env.MP_PUBLIC_KEY || '').trim() && !publicKey()) {
    console.error('ERRO: MP_PUBLIC_KEY não é uma Public Key (pode ser o Access Token, que é secreto). O valor foi bloqueado e o cartão fica desativado até a correção.');
  }
}

// Webhook por pagamento: funciona mesmo se a aplicação do Mercado Pago for
// usada por outro projeto. A API só aceita endereço público (https).
function notificationUrl() {
  const base = (process.env.APP_URL || '').replace(/\/$/, '');
  return base.startsWith('https://') ? { notification_url: `${base}/api/billing/webhook` } : {};
}

// 'AAAA-MM-DDTHH:mm:ss.000-03:00', formato exigido em date_of_expiration.
const brazilIso = (date) => new Date(date.getTime() - 3 * 60 * 60 * 1000).toISOString().replace('Z', '-03:00');

function createPixPayment({ amount, description, payerEmail, externalReference, expiresAt, idempotencyKey }) {
  return new Payment(getClient()).create({
    body: {
      transaction_amount: amount,
      description,
      payment_method_id: 'pix',
      external_reference: externalReference,
      date_of_expiration: brazilIso(expiresAt),
      payer: { email: payerEmail },
      ...notificationUrl()
    },
    requestOptions: { idempotencyKey }
  });
}

function createCardPayment({ amount, description, payerEmail, externalReference, card, idempotencyKey }) {
  return new Payment(getClient()).create({
    body: {
      transaction_amount: amount,
      description,
      token: card.token,
      installments: 1,
      payment_method_id: card.paymentMethodId,
      ...(card.issuerId ? { issuer_id: Number(card.issuerId) } : {}),
      external_reference: externalReference,
      statement_descriptor: 'ADAPTERCARDS',
      payer: { email: payerEmail, identification: card.identification },
      ...notificationUrl()
    },
    requestOptions: { idempotencyKey, ...(card.deviceId ? { meliSessionId: card.deviceId } : {}) }
  });
}

// Assinatura mensal no cartão, já autorizada.
function createCardSubscription({ token, reason, payerEmail, amount, backUrl, externalReference, startDate }) {
  return new PreApproval(getClient()).create({
    body: {
      reason,
      external_reference: externalReference,
      payer_email: payerEmail,
      card_token_id: token,
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        start_date: startDate.toISOString(),
        transaction_amount: amount,
        currency_id: 'BRL'
      },
      back_url: backUrl,
      status: 'authorized'
    }
  });
}

const getSubscription = (id) => new PreApproval(getClient()).get({ id });

const cancelSubscription = (id) => new PreApproval(getClient()).update({ id, body: { status: 'cancelled' } });

// Troca de plano: novo valor mensal, aplicado nas próximas cobranças.
const updateSubscriptionAmount = (id, { amount, reason }) => new PreApproval(getClient()).update({
  id,
  body: { reason, auto_recurring: { transaction_amount: amount, currency_id: 'BRL' } }
});

// Pagamento mensal de uma assinatura (authorized payment).
const getAuthorizedPayment = (id) => new Invoice(getClient()).get({ id });

// Pagamento (para detectar estorno: status refunded / charged_back).
const getPayment = (id) => new Payment(getClient()).get({ id });

// Contestação (chargeback): traz o payment_id do pagamento contestado.
const getChargeback = (id) => new Chargeback(getClient()).get({ id });

// Valida o header x-signature do webhook. Lança erro se inválido.
// IDs alfanuméricos (ex.: assinaturas) entram no HMAC em minúsculas segundo a
// regra do Mercado Pago; o SDK usa o ID como veio. Por isso, se a primeira
// validação falhar e o ID tiver letras, tenta de novo em minúsculas. As duas
// tentativas exigem a chave secreta: notificação forjada continua recusada.
function validateWebhookSignature({ xSignature, xRequestId, dataId }) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) throw new Error('MP_WEBHOOK_SECRET não configurado');
  try {
    WebhookSignatureValidator.validate({ xSignature, xRequestId, dataId, secret });
  } catch (err) {
    const lower = typeof dataId === 'string' ? dataId.toLowerCase() : dataId;
    if (!lower || lower === dataId) throw err;
    WebhookSignatureValidator.validate({ xSignature, xRequestId, dataId: lower, secret });
  }
}

// Recurso inexistente no Mercado Pago (ex.: ID fictício de uma simulação).
const isNotFound = (err) => err?.status === 404 || err?.name === 'MPNotFoundError';

module.exports = {
  isConfigured, publicKey, warnPublicKey, errorMessage, isNotFound,
  createPixPayment, createCardPayment, createCardSubscription, getSubscription, cancelSubscription, updateSubscriptionAmount, getAuthorizedPayment, getPayment, getChargeback,
  validateWebhookSignature
};
