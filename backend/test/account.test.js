// Senha, e-mail, bloqueio, exclusão e links.
const { test, before, after } = require('node:test');
const { start, db, mpx, mails, mp } = require('./support/harness');
const assert = require('node:assert');
const bcrypt = require('bcryptjs');
const st = require('../services/storage');
const { PreApproval } = require('mercadopago');
const mt = (o, q) =>
  Object.entries(q).every(([k, c]) => (k === '$or' ? c.some((x) => mt(o, x)) : String(o[k]) === String(c)));
for (const n of ['Customer', 'Event']) {
  require('../models/' + n).deleteMany = async (q) => {
    db[n] = db[n].filter((o) => !mt(o, q));
    return {};
  };
}
require('../models/Tag').updateMany = async (q, u) => {
  db.Tag.filter((o) => mt(o, q)).forEach((o) => Object.assign(o, u.$set));
};
const deleted = [];
const S3 = require('@aws-sdk/client-s3').S3Client;
S3.prototype.send = async (c) => {
  deleted.push(c.input.Key);
};
const oid = () => new (require('mongoose').Types.ObjectId)();
let base,
  n = 0;
const call = async (m, p, b, h = {}) => {
  const r = await fetch(base + p, {
    method: m,
    headers: { 'content-type': 'application/json', ...h },
    body: b ? JSON.stringify(b) : undefined
  });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  return { s: r.status, b: j };
};
const U = require('../models/User'),
  A = { 'x-admin-key': 'x'.repeat(40) };
const mk = async (x = {}) => {
  const i = ++n;
  const u = await U.create({
    id: 'u-' + i,
    slug: 'loja-' + i,
    email: 'l' + i + '@ex.com',
    password: await bcrypt.hash('senha-velha', 4),
    profileType: 'menu',
    signupSource: 'subscription',
    name: 'Loja ' + i,
    subscription: { status: 'active', activeUntil: new Date(Date.now() + 20 * 864e5) },
    ...x
  });
  return db.User.find((r) => r.id === u.id);
};
const login = async (u, p = 'senha-velha') => call('POST', '/auth/login', { email: u.email, password: p });
const T = [];
const t = (a, f) => T.push([a, f]);
const bear = (k) => ({ authorization: 'Bearer ' + k });
t('senha: exige a atual, derruba os outros logins e mantém este', async () => {
  const u = await mk();
  const a = (await login(u)).b.token,
    b = (await login(u)).b.token;
  let r = await call(
    'POST',
    '/auth/change-password',
    { currentPassword: 'errada', password: 'senha-nova-1' },
    bear(a)
  );
  assert.equal(r.s, 400);
  r = await call(
    'POST',
    '/auth/change-password',
    { currentPassword: { $ne: 1 }, password: 'senha-nova-1' },
    bear(a)
  );
  assert.equal(r.s, 400);
  r = await call(
    'POST',
    '/auth/change-password',
    { currentPassword: 'senha-velha', password: 'curta' },
    bear(a)
  );
  assert.equal(r.s, 400);
  assert.equal(
    (
      await call('POST', '/auth/change-password', {
        currentPassword: 'senha-velha',
        password: 'senha-nova-1'
      })
    ).s,
    401
  );
  r = await call(
    'POST',
    '/auth/change-password',
    { currentPassword: 'senha-velha', password: 'senha-nova-1' },
    bear(a)
  );
  assert.equal(r.s, 200, JSON.stringify(r.b));
  assert.equal((await call('GET', '/auth/me', null, bear(b))).s, 401);
  assert.equal((await call('GET', '/auth/me', null, bear(r.b.token))).s, 200);
  assert.equal((await login(u)).s, 400);
  assert.equal((await login(u, 'senha-nova-1')).s, 200);
  assert(mails.at(-1).subject.startsWith('Sua senha'));
});
t('e-mail: só muda com o link do endereço novo, uma vez', async () => {
  const u = await mk(),
    o = await mk();
  const k = bear((await login(u)).b.token);
  assert.equal((await call('POST', '/auth/change-email', { email: 'novo@ex.com', password: 'x' }, k)).s, 400);
  assert.equal(
    (await call('POST', '/auth/change-email', { email: o.email.toUpperCase(), password: 'senha-velha' }, k))
      .s,
    400
  );
  const old = u.email;
  let r = await call('POST', '/auth/change-email', { email: 'Novo@ex.com', password: 'senha-velha' }, k);
  assert.equal(r.s, 200, JSON.stringify(r.b));
  assert(!JSON.stringify(r.b).match(/[a-f0-9]{64}/));
  assert.equal(u.email, old);
  const m = mails.at(-1);
  assert.equal(m.to, 'novo@ex.com');
  const tk = m.text.match(/token=([a-f0-9]{64})/)[1];
  assert.equal((await call('POST', '/auth/confirm-email', { token: 'a'.repeat(64) })).s, 400);
  assert.equal((await call('POST', '/auth/confirm-email', { token: { $ne: 1 } })).s, 400);
  r = await call('POST', '/auth/confirm-email', { token: tk });
  assert.equal(r.s, 200, JSON.stringify(r.b));
  assert.equal(u.email, 'novo@ex.com');
  assert.equal(mails.at(-1).to, old);
  assert.equal((await call('POST', '/auth/confirm-email', { token: tk })).s, 400);
  assert.equal((await login(u)).s, 200);
});
t('e-mail: link vencido ou endereço tomado no meio é recusado', async () => {
  const u = await mk();
  const k = bear((await login(u)).b.token);
  const go = async (e) => {
    const r = await call('POST', '/auth/change-email', { email: e, password: 'senha-velha' }, k);
    assert.equal(r.s, 200);
    return mails.at(-1).text.match(/token=([a-f0-9]{64})/)[1];
  };
  let tk = await go('v1@ex.com');
  u.emailChangeExpires = new Date(Date.now() - 1);
  assert.equal((await call('POST', '/auth/confirm-email', { token: tk })).s, 400);
  tk = await go('v2@ex.com');
  await mk({ email: 'v2@ex.com' });
  assert.equal((await call('POST', '/auth/confirm-email', { token: tk })).s, 400);
  assert(u.email.startsWith('l'));
});
t('bloqueio: tira do ar, corta painel e cancela o cartão; desbloqueio volta', async () => {
  const u = await mk();
  u.subscription.subscriptionId = 'pre-1';
  const k = bear((await login(u)).b.token);
  assert.equal((await call('POST', `/admin/users/${u.id}/block`, { blocked: true })).s, 401);
  assert.equal((await call('POST', `/admin/users/${u.id}/block`, { blocked: 'x' }, A)).s, 400);
  let r = await call('POST', `/admin/users/${u.id}/block`, { blocked: true }, A);
  assert.equal(r.s, 200, JSON.stringify(r.b));
  assert(r.b.user.blockedAt && r.b.user.subscription.online === false && !r.b.warning);
  assert(mpx.calls.some((c) => c.t === 'upd' && c.a.id === 'pre-1'));
  assert.equal(u.subscription.status, 'canceled');
  assert.equal((await call('GET', '/users/slug/' + u.slug)).s, 403);
  assert.equal((await call('GET', '/auth/me', null, k)).s, 403);
  assert.equal((await login(u)).s, 403);
  assert.equal((await login(u, 'errada')).s, 400);
  assert(!(await call('GET', '/og/' + u.slug)).b.includes(u.name));
  assert.equal((await call('POST', '/coupons/check', { slug: u.slug, code: 'X10' })).s, 404);
  r = await call('POST', `/admin/users/${u.id}/block`, { blocked: false }, A);
  assert.equal(r.b.user.blockedAt, null);
  assert.equal((await call('GET', '/users/slug/' + u.slug)).s, 200);
  assert.equal((await call('GET', '/auth/me', null, k)).s, 200);
  const p = await mk({ profileType: 'pet', slug: 'PET-' + n, id: 'PET-' + n, signupSource: 'tag' });
  await call('POST', `/admin/users/${p.id}/block`, { blocked: true }, A);
  assert.equal((await call('GET', '/users/slug/' + p.slug)).s, 403);
});
t('exclusão: apaga só o que é da conta e libera as tags', async () => {
  const u = await mk(),
    o = await mk();
  const img = (i) => `http://x/c/${String(1e12 + i)}-${'ab'.repeat(8)}.webp`;
  u.avatar = img(1);
  u.theme = { ...u.theme, backgroundImage: img(2) };
  o.avatar = img(2);
  db.Tag.push(
    { id: 't1', isActivated: true, activatedBy: u._id, profileType: 'menu' },
    { id: 't2', isActivated: true, activatedBy: o._id, profileType: 'menu' }
  );
  db.Customer.push({ profile: u.id }, { profile: o.id });
  db.Event.push({ profile: u.id }, { profile: o.id });
  assert.equal((await call('DELETE', '/admin/users/' + u.id, { confirm: u.slug })).s, 401);
  assert.equal((await call('DELETE', '/admin/users/' + u.id, { confirm: 'errado' }, A)).s, 400);
  assert.equal((await call('DELETE', '/admin/users/' + u.id, null, A)).s, 400);
  u.subscription.subscriptionId = 'pre-2';
  const up = PreApproval.prototype.update;
  PreApproval.prototype.update = async () => {
    throw Error('outra conta');
  };
  let r = await call('DELETE', '/admin/users/' + u.id, { confirm: u.slug }, A);
  assert.equal(r.s, 409);
  assert.equal(r.b.code, 'subscription_not_canceled');
  assert(db.User.includes(u) && db.Customer.length === 2);
  r = await call('DELETE', '/admin/users/' + u.id, { confirm: u.slug, force: true }, A);
  PreApproval.prototype.update = up;
  assert.equal(r.s, 200, JSON.stringify(r.b));
  await new Promise((z) => setTimeout(z, 150));
  assert(!db.User.some((x) => x.id === u.id) && db.User.some((x) => x.id === o.id));
  assert.deepEqual([db.Customer.length, db.Event.length], [1, 1]);
  assert.equal(db.Tag.find((x) => x.id === 't1').isActivated, false);
  assert.equal(db.Tag.find((x) => x.id === 't2').isActivated, true);
  assert.deepEqual(deleted, ['1000000000001-abababababababab.webp']);
});
t('links: maiúscula, link antigo, pet em maiúscula e prévia da tag', async () => {
  const u = await mk({ previousSlugs: ['antigo-x'] });
  db.Tag.push({ id: 'TagZ9', isActivated: true, activatedBy: u._id });
  for (const s of [u.slug.toUpperCase(), 'Antigo-X'])
    assert.equal((await call('GET', '/users/slug/' + s)).b.slug, u.slug, s);
  const p = await mk({
    profileType: 'pet',
    slug: 'TAG-REX',
    id: 'TAG-REX',
    signupSource: 'tag',
    name: 'Rex',
    pet: { name: 'Rex' }
  });
  assert.equal((await call('GET', '/users/slug/TAG-REX')).b.slug, 'TAG-REX');
  assert((await call('GET', '/og/TAG-REX')).b.includes('Rex'));
  assert((await call('GET', '/og/' + u.slug.toUpperCase())).b.includes(u.name));
  assert((await call('GET', '/og/tag/TagZ9')).b.includes(u.name));
  assert.equal((await call('GET', '/users/tag/TagZ9')).b.slug, u.slug);
  assert.equal((await call('GET', '/og/tag/nada')).s, 404);
  assert.equal((await call('GET', '/users/slug/nada')).s, 404);
});
t('campos novos não vazam na página pública nem são editáveis', async () => {
  const u = await mk();
  const pub = JSON.stringify((await call('GET', '/users/slug/' + u.slug)).b);
  assert(!/pendingEmail|blockedAt|emailChange/.test(pub));
  const k = bear((await login(u)).b.token);
  const src = require('node:fs')
    .readFileSync(__dirname + '/../controllers/userController.js', 'utf8')
    .match(/UPDATABLE_FIELDS = \[[^\]]+/)[0];
  assert(!/email'|pendingEmail|blockedAt/.test(src));
  assert(k);
});
console.error = () => {};
console.warn = () => {};
t('salvar: grava a saúde do pet, ignora campos internos e explica o erro', async () => {
  const u = await mk({ profileType: 'pet' });
  const k = bear((await login(u)).b.token);
  const path = '/users/' + u.id;
  const ok = await call(
    'PUT',
    path,
    { name: 'Thor', pet: { health: { allergies: 'Frango' } }, email: 'x@ex.com', tokenVersion: 9 },
    k
  );
  assert.equal(ok.s, 200, JSON.stringify(ok.b));
  assert.equal(db.User.find((x) => x.id === u.id).pet.health.allergies, 'Frango');
  assert.notEqual(db.User.find((x) => x.id === u.id).email, 'x@ex.com');
  assert(!ok.b.password);
  const other = await mk();
  // O endereço é ignorado: vale sempre a conta do login.
  await call('PUT', '/users/' + other.id, { name: 'Invasor' }, k);
  assert.equal(db.User.find((x) => x.id === other.id).name, other.name);
  assert.notEqual(other.name, 'Invasor');
  const noName = await call('PUT', '/users/' + other.id, { products: [{ name: 'Suco' }, { name: '' }] }, k);
  assert.equal(noName.s, 400);
  assert.match(noName.b.message, /2º produto/);
});

let server;
before(async () => {
  server = await start();
  base = server.url;
});
after(() => server.close());
for (const [name, run] of T) test(name, run);
