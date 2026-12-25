// Pagamentos repetidos, tolerância do cartão e validação ao salvar.
const { test, before, after } = require('node:test');
const { start, db, mpx, mails } = require('./support/harness');
const assert = require('node:assert');
const DAY = 864e5;
let base;
const sp = require('../services/subscriptionPayments'),
  M = require('../models/User'),
  plans = require('../utils/plans'),
  rr = require('../services/renewalReminder');
const call = async (m, p, b, t) => {
  const r = await fetch(base + p, {
    method: m,
    headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) },
    body: b ? JSON.stringify(b) : undefined
  });
  return { s: r.status, b: await r.json() };
};
const su = (n, x = {}) => ({
  profileType: 'menu',
  name: 'Loja ' + n,
  slug: 'loja-' + n,
  email: n + '@ex.com',
  password: '12345678',
  phone: '21999999999',
  acceptTerms: true,
  tier: 30,
  shipping: { postalCode: '20000000', street: 'R', number: '1', district: 'B', city: 'Rio', state: 'RJ' },
  ...x
});
const card = {
  token: 'tok_12345678',
  recurringToken: 'rec_12345678',
  paymentMethodId: 'visa',
  issuerId: '25',
  document: '52998224725'
};
const U = (n) => db.User.find((u) => u.email === n + '@ex.com');
const days = (u) => (u.subscription.activeUntil - Date.now()) / DAY;
const approve = (id) =>
  Object.assign(mpx.pays[id], { status: 'approved', date_approved: new Date().toISOString() });
const hook = (id, type = 'payment') =>
  fetch(base + `/billing/webhook?data.id=${id}&type=${type}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': String(Math.random()) },
    body: '{}'
  }).then((r) => r.status);
const setUntil = (n, d) => {
  const s = U(n).subscription;
  s.activeUntil = new Date(Date.now() + d * DAY);
  s.payments.at(-1).coveredUntil = s.activeUntil;
};
const cardAcc = async (n) => {
  const r = await call('POST', '/billing/checkout/card', { ...su(n), card });
  assert.equal(r.s, 201);
  return r.b.token;
};
const reject = (n) => {
  const id = String(++mpx.seq);
  mpx.inv[id] = {
    id,
    preapproval_id: U(n).subscription.subscriptionId,
    payment: { id: 'r' + id, status: 'rejected' }
  };
  return hook(id, 'subscription_authorized_payment');
};
const T = [];
const t = (n, f) => T.push([n, f]);
t('Dois Pix pagos no cadastro: 2 meses, maior plano', async () => {
  await call('POST', '/billing/checkout/pix', su('a'));
  const a = mpx.seq;
  await call('POST', '/billing/checkout/pix', su('a', { tier: 50 }));
  const b = mpx.seq;
  approve(a);
  await hook(a);
  approve(b);
  await hook(b);
  assert(days(U('a')) > 58, days(U('a')));
  assert.equal(U('a').subscription.tier, 50);
  mpx.pays[a].status = 'refunded';
  await hook(a);
  assert(days(U('a')) > 26 && days(U('a')) < 32, 'estorno de um: ' + days(U('a')));
});
t('5 pagamentos simultâneos + estorno: nada se perde', async () => {
  await cardAcc('b');
  const u = () => M.findOne({ id: U('b').id });
  const us = await Promise.all([1, 2, 3, 4, 5].map(u));
  await Promise.all(
    us.map((x, i) => sp.creditPayment(x, { paymentId: 'P' + i, chargeDate: plans.todayInBrazil() }))
  );
  assert.equal(U('b').subscription.payments.length, 6);
  assert(days(U('b')) > 178);
  await sp.creditPayment(us[0], { paymentId: 'P0', chargeDate: '2026-12-25' });
  assert.equal(U('b').subscription.payments.length, 6);
});
t('Conta antiga sem o campo rev recebe crédito', async () => {
  await cardAcc('b2');
  delete U('b2').subscription.rev;
  await sp.creditPayment(await M.findOne({ id: U('b2').id }), {
    paymentId: 'Z',
    chargeDate: plans.todayInBrazil()
  });
  assert.equal(U('b2').subscription.payments.length, 2);
});
t('Cartão recusado: 3 dias no ar, avisos, paga Pix e segue', async () => {
  const k = await cardAcc('c');
  const now = new Date();
  now.setUTCHours(15);
  assert.equal(await reject('c'), 200);
  assert(!U('c').subscription.cardFailedAt, 'mês longe do fim não marca');
  setUntil('c', 0.4);
  await reject('c');
  assert(U('c').subscription.cardFailedAt);
  let me = (await call('GET', '/billing/me', null, k)).b;
  assert(me.cardFailed && me.canPay && me.canPayPix && me.canCancel && !me.hasSubscription);
  assert(new Date(me.onlineUntil) - Date.now() > 3 * DAY);
  mails.length = 0;
  U('c').subscription.activeUntil = new Date(+now + 0.4 * DAY);
  U('c').subscription.payments.at(-1).coveredUntil = U('c').subscription.activeUntil;
  await rr.runRenewalReminders(now);
  await rr.runRenewalReminders(now);
  assert.equal(mails.filter((m) => m.to === 'c@ex.com').length, 1);
  console.log(mails.find((m) => m.to === 'c@ex.com').text.split('\n')[0]);
  setUntil('c', -2);
  const due = plans.todayInBrazil(U('c').subscription.activeUntil);
  assert.equal((await call('GET', '/users/slug/loja-c')).s, 200);
  const r = await call('POST', '/billing/pix', {}, k);
  assert.equal(r.s, 201);
  approve(r.b.paymentId);
  await Promise.all([hook(r.b.paymentId), call('GET', '/billing/pix/' + r.b.paymentId, null, k)]);
  const s = U('c').subscription;
  assert.equal(+s.activeUntil, +plans.endOfDayPlusMonths(due, 1));
  assert.equal(s.cardFailedAt, null);
  assert.equal(s.subscriptionId, '');
  assert.equal(s.payments.length, 2);
});
t('Depois da tolerância sai do ar e avisa', async () => {
  await cardAcc('d');
  setUntil('d', -3.2);
  assert.equal((await call('GET', '/users/slug/loja-d')).s, 403);
  const now = new Date();
  now.setUTCHours(15);
  U('d').subscription.activeUntil = new Date(+now - 3.2 * DAY);
  U('d').subscription.payments.at(-1).coveredUntil = U('d').subscription.activeUntil;
  mails.length = 0;
  await rr.runRenewalReminders(now);
  assert.equal(mails.filter((m) => m.to === 'd@ex.com' && /saiu do ar/.test(m.subject)).length, 1);
});
t('Nova tentativa do Mercado Pago aprovada limpa o aviso', async () => {
  await cardAcc('e');
  setUntil('e', -1);
  await reject('e');
  const id = String(++mpx.seq);
  mpx.inv[id] = {
    id,
    preapproval_id: U('e').subscription.subscriptionId,
    debit_date: new Date().toISOString(),
    payment: { id: 'ok' + id, status: 'approved' }
  };
  await hook(id, 'subscription_authorized_payment');
  assert.equal(U('e').subscription.cardFailedAt, null);
  assert(U('e').subscription.subscriptionId);
  assert(days(U('e')) > 26);
});
t('Trocar cartão na tolerância cobra e religa', async () => {
  const k = await cardAcc('f');
  setUntil('f', -1);
  const n = mpx.calls.filter((c) => c.t === 'pay').length;
  const r = await call('POST', '/billing/card', { card }, k);
  assert.equal(r.b.autoRenew, true, JSON.stringify(r.b));
  assert.equal(mpx.calls.filter((c) => c.t === 'pay').length, n + 1);
  assert(days(U('f')) > 26);
  assert(!(await call('GET', '/billing/me', null, k)).b.cardFailed);
});
t('Sem tolerância: Pix, data manual, cancelado, estorno', async () => {
  await call('POST', '/billing/checkout/pix', su('g'));
  approve(mpx.seq);
  await hook(mpx.seq);
  setUntil('g', -1);
  assert.equal((await call('GET', '/users/slug/loja-g')).s, 403);
  const k = await cardAcc('h');
  U('h').subscription.activeUntil = new Date(Date.now() - DAY);
  assert.equal((await call('GET', '/users/slug/loja-h')).s, 403);
  setUntil('h', -1);
  assert.equal((await call('GET', '/users/slug/loja-h')).s, 200);
  assert.equal((await call('POST', '/billing/cancel', {}, k)).s, 200);
  assert.equal((await call('GET', '/users/slug/loja-h')).s, 403);
});
console.error = () => {};
console.warn = () => {};
let server;
before(async () => {
  server = await start();
  base = server.url;
});
after(() => server.close());
for (const [name, run] of T) test(name, run);
