// Pagamento: Pix, cartão, webhook, renovação e estorno.
const { test, before, after } = require('node:test');
const { start, db, mpx, mails } = require('./support/harness');
const assert = require('node:assert');
const { PreApproval } = require('mercadopago');
const DAY = 864e5;
let base;
const call = async (m, p, b, t) => {
  const r = await fetch(base + p, {
    method: m,
    headers: {
      'content-type': 'application/json',
      ...(t ? { authorization: 'Bearer ' + t, 'x-auth-token': t } : {})
    },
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
const approve = (id) =>
  Object.assign(mpx.pays[id], { status: 'approved', date_approved: new Date().toISOString() });
const hook = (id, n = Math.random()) =>
  fetch(base + `/billing/webhook?data.id=${id}&type=payment`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': String(n) },
    body: '{}'
  }).then((r) => r.status);
const U = (e) => db.User.find((u) => u.email === e + '@ex.com');
const days = (u) => (u.subscription.activeUntil - Date.now()) / DAY;
const T = [];
const t = (n, f) => T.push([n, f]);
const pixSignup = async (n) => {
  const r = await call('POST', '/billing/checkout/pix', su(n));
  assert.equal(r.s, 201, JSON.stringify(r.b));
  return { ...r.b, pid: mpx.seq };
};
const st = (c) => call('POST', `/billing/checkout/${c.checkoutId}/status`, { key: c.key });
t('Pix: sem pagar não existe conta nem login', async () => {
  const c = await pixSignup('a');
  assert.equal((await st(c)).b.status, 'waiting');
  assert(!U('a'));
  assert.equal(
    (await call('POST', '/auth/login', { email: 'a@ex.com', password: '12345678' })).s >= 400,
    true
  );
  const p = db.PendingSignup.find((x) => x._id === c.checkoutId);
  assert(p.expiresAt - Date.now() <= DAY);
  assert(!JSON.stringify(p).includes('12345678"'));
});
t('Pix: pago vira conta no ar, com login e e-mail', async () => {
  const c = await pixSignup('b');
  approve(c.pid);
  const r = await st(c);
  assert.equal(r.b.status, 'done');
  assert(r.b.token);
  const u = U('b');
  assert(days(u) > 27 && days(u) < 32);
  assert.equal(u.subscription.payments.length, 1);
  assert(!r.b.autoRenew);
  assert(mails.some((m) => m.to === 'b@ex.com'));
  assert.equal(db.PendingSignup.find((x) => x._id === c.checkoutId).data, null);
  assert.equal((await call('GET', '/billing/me', null, r.b.token)).b.status, 'active');
  assert.equal((await call('POST', '/auth/login', { email: 'b@ex.com', password: '12345678' })).s, 200);
});
t('Pix: webhook com a página fechada cria a conta', async () => {
  const c = await pixSignup('c');
  approve(c.pid);
  assert.equal(await hook(c.pid), 200);
  assert(U('c'));
});
t('Webhooks e telas simultâneos: uma conta, um mês', async () => {
  const c = await pixSignup('d');
  approve(c.pid);
  await Promise.all([hook(c.pid), hook(c.pid), st(c), st(c), hook(c.pid)]);
  await hook(c.pid);
  assert.equal(db.User.filter((u) => u.email === 'd@ex.com').length, 1);
  assert.equal(U('d').subscription.payments.length, 1);
  assert.equal((await st(c)).b.status, 'done');
});
t('Chave errada não consulta nem recebe login', async () => {
  const c = await pixSignup('e');
  approve(c.pid);
  assert.equal((await st({ ...c, key: 'x' })).s, 404);
  assert.equal((await call('POST', `/billing/checkout/${c.checkoutId}/status`, { key: { $ne: '' } })).s, 404);
});
t('QR vencido avisa e apaga o cadastro', async () => {
  const c = await pixSignup('f');
  mpx.pays[c.pid].status = 'cancelled';
  assert.equal((await st(c)).b.status, 'expired');
  assert(!db.PendingSignup.some((x) => x._id === c.checkoutId));
});
t('E-mail tomado no meio: credita e NÃO entrega login', async () => {
  const c = await pixSignup('g');
  const c2 = await pixSignup('g');
  approve(c2.pid);
  assert((await st(c2)).b.token);
  approve(c.pid);
  const r = await st(c);
  assert.equal(r.b.login, true);
  assert(!r.b.token);
  assert.equal(U('g').subscription.payments.length, 2);
});
t('Link tomado no meio: conta com sufixo', async () => {
  const c = await pixSignup('h');
  const x = await call('POST', '/billing/checkout/pix', su('h2', { slug: 'loja-h' }));
  approve(mpx.seq);
  await hook(mpx.seq);
  approve(c.pid);
  await st(c);
  assert.match(U('h').slug, /^loja-h-[0-9a-f]{4}$/);
});
t('Valor menor não cria conta', async () => {
  const c = await pixSignup('i');
  approve(c.pid).transaction_amount = 1;
  assert.equal(await hook(c.pid), 500);
  assert(!U('i'));
});
t('Cartão aprovado: conta, 1º mês e renovação daqui a 1 mês', async () => {
  const r = await call('POST', '/billing/checkout/card', { ...su('j'), card });
  assert.equal(r.s, 201, JSON.stringify(r.b));
  assert(r.b.token && r.b.autoRenew);
  const pay = mpx.calls.filter((c) => c.t === 'pay').at(-1),
    pre = mpx.calls.filter((c) => c.t === 'pre').at(-1).body;
  assert.equal(pay.body.token, 'tok_12345678');
  assert.equal(pay.body.payer.identification.type, 'CPF');
  assert.equal(pre.card_token_id, 'rec_12345678');
  assert.equal(pre.status, 'authorized');
  const d = (new Date(pre.auto_recurring.start_date) - Date.now()) / DAY;
  assert(d > 26 && d < 32);
  assert(new Date(pre.auto_recurring.start_date) < U('j').subscription.activeUntil);
  assert(!JSON.stringify(db).includes('52998224725'));
  assert(U('j').subscription.subscriptionId);
});
t('Cartão recusado: mensagem e nada guardado', async () => {
  mpx.card = 'rejected';
  mpx.detail = 'cc_rejected_insufficient_amount';
  const n = db.PendingSignup.length;
  const r = await call('POST', '/billing/checkout/card', { ...su('k'), card });
  mpx.card = 'approved';
  mpx.detail = '';
  assert.equal(r.s, 400);
  assert.match(r.b.message, /limite/);
  assert(!U('k'));
  assert.equal(db.PendingSignup.length, n);
});
t('Cartão em análise: conta só quando aprovar, com renovação', async () => {
  mpx.card = 'in_process';
  const r = await call('POST', '/billing/checkout/card', { ...su('l'), card });
  mpx.card = 'approved';
  assert.equal(r.b.status, 'review');
  assert(!U('l'));
  approve(mpx.seq);
  assert.equal(await hook(mpx.seq), 200);
  assert(U('l').subscription.subscriptionId);
});
t('Rede caiu na cobrança: cadastro mantido, 503', async () => {
  mpx.net = true;
  const r = await call('POST', '/billing/checkout/card', { ...su('m'), card });
  mpx.net = false;
  assert.equal(r.s, 503);
  assert(db.PendingSignup.some((p) => p.data?.email === 'm@ex.com'));
});
t('Renovação falhou: conta paga mesmo assim', async () => {
  mpx.pre = 'x';
  const r = await call('POST', '/billing/checkout/card', { ...su('n'), card });
  mpx.pre = 'ok';
  assert.equal(r.s, 201);
  assert.equal(r.b.autoRenew, false);
  assert(days(U('n')) > 27);
});
const paid = async (n) => {
  const c = await pixSignup(n);
  approve(c.pid);
  return (await st(c)).b.token;
};
t('Renovar por Pix: só perto do vencimento, sem perder dias', async () => {
  const k = await paid('o');
  assert.equal((await call('POST', '/billing/pix', {}, k)).s, 400);
  U('o').subscription.activeUntil = new Date(Date.now() + 3 * DAY);
  U('o').subscription.payments[0].coveredUntil = U('o').subscription.activeUntil;
  const r = await call('POST', '/billing/pix', {}, k);
  assert.equal(r.s, 201, JSON.stringify(r.b));
  assert.equal((await call('GET', '/billing/pix/' + r.b.paymentId, null, k)).b.status, 'waiting');
  approve(r.b.paymentId);
  await Promise.all([hook(r.b.paymentId), call('GET', '/billing/pix/' + r.b.paymentId, null, k)]);
  assert(days(U('o')) > 30 && days(U('o')) < 36, days(U('o')));
  assert.equal(U('o').subscription.payments.length, 2);
});
t('Outra conta não consulta meu Pix', async () => {
  const k = await paid('p');
  U('p').subscription.activeUntil = new Date(Date.now() - DAY);
  const r = await call('POST', '/billing/pix', {}, k);
  const k2 = await paid('q');
  assert.equal((await call('GET', '/billing/pix/' + r.b.paymentId, null, k2)).s, 404);
});
t('Vencido com cartão falhando: paga Pix, volta e cancela a antiga', async () => {
  await call('POST', '/billing/checkout/card', { ...su('r'), card });
  const u = U('r');
  const k = (await call('POST', '/auth/login', { email: 'r@ex.com', password: '12345678' })).b.token;
  u.subscription.activeUntil = new Date(Date.now() - DAY);
  u.subscription.payments[0].coveredUntil = u.subscription.activeUntil;
  const me = (await call('GET', '/billing/me', null, k)).b;
  assert(me.canPay && !me.hasSubscription);
  const r = await call('POST', '/billing/pix', {}, k);
  approve(r.b.paymentId);
  await hook(r.b.paymentId);
  assert(days(U('r')) > 27);
  assert.equal(U('r').subscription.subscriptionId, '');
  assert(mpx.calls.some((c) => c.t === 'upd' && c.a.body.status === 'cancelled'));
});
t('Mês pago: cadastrar cartão não cobra de novo', async () => {
  const k = await paid('s');
  const n = mpx.calls.filter((c) => c.t === 'pay').length;
  const r = await call('POST', '/billing/card', { card }, k);
  assert.equal(r.b.autoRenew, true, JSON.stringify(r.b));
  assert.equal(mpx.calls.filter((c) => c.t === 'pay').length, n);
  assert.equal((await call('POST', '/billing/card', { card }, k)).s, 400);
});
t('Aumentar plano: limite só depois de pagar', async () => {
  const k = await paid('u');
  const r = await call('POST', '/billing/pix', { tier: 50 }, k);
  assert.equal(r.b.amount, 39.99);
  assert.equal(U('u').subscription.tier, 30);
  approve(r.b.paymentId);
  await hook(r.b.paymentId);
  assert.equal(U('u').subscription.tier, 50);
  assert.equal((await call('POST', '/billing/plan', { tier: 100 }, k)).s, 400);
});
const onCard = async (n) => {
  const r = await call('POST', '/billing/checkout/card', { ...su(n), card });
  assert(r.b.autoRenew, JSON.stringify(r.b));
  return r.b.token;
};
const preHook = async (id, status) => {
  PreApproval.prototype.get = async () => ({ id, status });
  const r = await fetch(base + `/billing/webhook?data.id=${id}&type=subscription_preapproval`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': String(Math.random()) },
    body: '{}'
  });
  assert.equal(r.status, 200);
};
t('Renova no cartão: aumentar o plano cobra na hora e troca a renovação', async () => {
  const k = await onCard('w');
  const old = U('w').subscription.subscriptionId;
  assert.equal((await call('POST', '/billing/plan', { tier: 100 }, k)).s, 400);
  assert.equal((await call('POST', '/billing/pix', { tier: 100 }, k)).s, 400);
  assert.equal(U('w').subscription.tier, 30);
  const n = mpx.calls.length;
  const r = await call('POST', '/billing/card', { tier: 100, card }, k);
  assert.equal(r.b.autoRenew, true, JSON.stringify(r.b));
  const made = mpx.calls.slice(n);
  assert.equal(made.find((c) => c.t === 'pay').body.transaction_amount, 59.99);
  assert.equal(made.find((c) => c.t === 'pre').body.auto_recurring.transaction_amount, 59.99);
  assert(made.some((c) => c.t === 'upd' && c.a.id === old && c.a.body.status === 'cancelled'));
  assert.equal(U('w').subscription.tier, 100);
  assert.notEqual(U('w').subscription.subscriptionId, old);
  assert(days(U('w')) > 55, 'ganha mais um mês');
  assert.equal((await call('POST', '/billing/plan', { tier: 30 }, k)).s, 200);
  assert.equal(U('w').subscription.tier, 30);
});
t('Cartão recusado ao aumentar: plano e renovação ficam como estavam', async () => {
  const k = await onCard('x');
  const { subscriptionId, activeUntil } = U('x').subscription;
  mpx.card = 'rejected';
  const r = await call('POST', '/billing/card', { tier: 50, card }, k);
  mpx.card = 'approved';
  assert(r.s >= 400);
  assert.equal(U('x').subscription.tier, 30);
  assert.equal(U('x').subscription.subscriptionId, subscriptionId);
  assert.equal(+U('x').subscription.activeUntil, +activeUntil);
});
t('Renovação pausada no Mercado Pago aparece no painel e pode ser refeita', async () => {
  const k = await onCard('y');
  const id = U('y').subscription.subscriptionId;
  await preHook(id, 'paused');
  let me = (await call('GET', '/billing/me', null, k)).b;
  assert(me.paused && me.canPay && !me.hasSubscription && me.active);
  await preHook(id, 'authorized');
  me = (await call('GET', '/billing/me', null, k)).b;
  assert(!me.paused && me.hasSubscription);
  await preHook(id, 'paused');
  assert.equal((await call('POST', '/billing/card', { card }, k)).b.autoRenew, true);
  assert.equal(U('y').subscription.pausedAt, null);
  assert.notEqual(U('y').subscription.subscriptionId, id);
});
t('Pix pago depois de excluir a conta avisa o administrador', async () => {
  const k = await paid('z');
  const r = await call('POST', '/billing/pix', { tier: 50 }, k);
  db.User.splice(db.User.indexOf(U('z')), 1);
  approve(r.b.paymentId);
  process.env.ALERT_EMAIL = 'admin@ex.com';
  assert.equal(await hook(r.b.paymentId), 200);
  delete process.env.ALERT_EMAIL;
  assert(mails.some((m) => m.to === 'admin@ex.com' && m.text.includes(r.b.paymentId)));
});
t('Estorno do Pix tira do ar', async () => {
  const c = await pixSignup('v');
  approve(c.pid);
  await st(c);
  mpx.pays[c.pid].status = 'refunded';
  await hook(c.pid);
  assert(days(U('v')) < 0);
});
t('Pagamento de outro projeto é ignorado', async () => {
  mpx.pays[5] = { id: 5, status: 'approved', external_reference: 'pedido-99', transaction_amount: 9 };
  assert.equal(await hook(5), 200);
});
t('Rotas antigas saíram; dados inválidos 400', async () => {
  const r = await fetch(base + '/billing/signup', { method: 'POST' });
  assert.equal(r.status, 404);
  assert.equal((await call('POST', '/billing/checkout/pix', su('z', { password: '1' }))).s, 400);
  assert.equal(
    (await call('POST', '/billing/checkout/card', { ...su('z'), card: { ...card, document: '111' } })).s,
    400
  );
});
t('Pix: corpo enviado ao Mercado Pago', async () => {
  const b = mpx.calls.find((c) => c.t === 'pay' && c.body.payment_method_id === 'pix').body;
  assert.match(b.date_of_expiration, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}-03:00$/);
  const m = (new Date(b.date_of_expiration) - Date.now()) / 6e4;
  assert(m > 55 && m <= 60);
  assert(b.description.length <= 60);
  assert.equal(b.notification_url, 'https://exemplo.test/api/billing/webhook');
});
t('Avisos: um por etapa, nunca para cartão ou cancelado', async () => {
  const {
    runRenewalReminders
  } = require('C:/Users/AdapterCO/Desktop/adapter3d/backend/services/renewalReminder');
  mails.length = 0;
  for (const u of db.User) u.subscription.activeUntil = new Date(Date.now() + 40 * DAY);
  const now = new Date();
  now.setUTCHours(15);
  const set = (n, d) => (U(n).subscription.activeUntil = new Date(+now + d * DAY));
  set('b', 2.5);
  set('j', 2.5);
  set('v', 2.5);
  await runRenewalReminders(now);
  await runRenewalReminders(now);
  assert.deepEqual(
    mails.map((m) => m.to),
    ['b@ex.com']
  );
  set('b', 0.4);
  await runRenewalReminders(now);
  set('b', -0.5);
  await runRenewalReminders(now);
  assert.equal(mails.length, 3);
  console.log('   ', mails.map((m) => m.subject).join(' | '));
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
