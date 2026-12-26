// API pública, upload real de foto e novas tentativas de e-mail.
const { test, before, after } = require('node:test');
// API publica, upload real (multer+sharp), e-mail com nova tentativa
const { start, db, mails } = require('./support/harness');
const assert = require('node:assert');
const jwt = require('jsonwebtoken'),
  sharp = require('sharp'),
  M = require('../models/User');
const { S3Client } = require('@aws-sdk/client-s3');
const puts = [];
S3Client.prototype.send = async (c) => {
  puts.push(c);
  return {};
};
const mailer = require('../services/mailer');
const log = [];
console.error = (...a) => log.push(a.join(' '));
let base;
const T = [];
const t = (n, f) => T.push([n, f]);
const d = new M({
  id: 'u1',
  email: 'u1@ex.com',
  password: 'x',
  name: 'Bella',
  slug: 'bella',
  profileType: 'menu',
  signupSource: 'admin',
  whatsapp: '21999999999',
  products: [{ id: 'p1', name: 'Pizza', price: 1000 }],
  orderSettings: { coupons: [{ code: 'DEZ', type: 'percent', value: 10 }] }
}).toObject();
db.User.push(d);
t('API publica so com campos permitidos', async () => {
  d.subscription.activeUntil = new Date(Date.now() + 864e5 * 9);
  const r = await fetch(base + '/users/slug/bella');
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  for (const k of [
    '_id',
    'id',
    'reports',
    'emailReports',
    'email',
    'subscription',
    'shipping',
    'signupSource',
    'tokenVersion',
    'password',
    'createdAt'
  ])
    assert(!(k in j), k);
  assert(j.products.length && j.theme !== undefined && j.whatsapp && j.orderSettings.hasCoupons);
  assert(!j.orderSettings.coupons);
  console.log('   campos:', Object.keys(j).join(','));
});
t('Pagina do produto: salva limpo, sai na API publica e na previa do QR', async () => {
  d.subscription.activeUntil = new Date(Date.now() + 864e5 * 9);
  const token = jwt.sign({ user: { id: 'u1', v: 0 } }, 'teste');
  const id = 'a'.repeat(24);
  const product = {
    _id: id,
    name: 'Scooter X',
    price: 799000,
    image: 'https://a.b/1.webp',
    gallery: ['https://a.b/1.webp', 'https://a.b/2.webp', 'https://a.b/2.webp', 'javascript:alert(1)'],
    video: ' youtu.be/dQw4w9WgXcQ ',
    specs: [{ name: ' Autonomia ', value: '60 km' }, { name: '', value: ' ' }]
  };
  const before = d.products;
  const r = await fetch(base + '/users/u1', {
    method: 'PUT',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ products: [product] })
  });
  assert.equal(r.status, 200, await r.clone().text());
  const pub = (await (await fetch(base + '/users/slug/bella')).json()).products[0];
  assert.deepEqual(pub.gallery, ['https://a.b/2.webp']);
  assert.equal(pub.video, 'https://youtu.be/dQw4w9WgXcQ');
  assert.deepEqual(pub.specs, [{ name: 'Autonomia', value: '60 km' }]);
  const og = await (await fetch(base + `/og/tag/u1?p=${id}&qr=1`)).text();
  assert.match(og, /og:title" content="Scooter X/);
  db.User.find((u) => u.id === 'u1').products = before;
});
t('Upload de foto com as bibliotecas novas', async () => {
  const tok = jwt.sign({ user: { id: 'u1', v: 0 } }, 'teste');
  const img = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer();
  for (const field of ['image']) {
    const f = new FormData();
    f.append(field, new Blob([img], { type: 'image/jpeg' }), 'a.jpg');
    const r = await fetch(base + '/upload', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tok },
      body: f
    });
    assert.equal(r.status, 200, await r.clone().text());
    const m = await sharp(puts.at(-1).input.Body).metadata();
    assert.equal(m.format, 'webp');
    assert.equal(m.width, 1600);
  }
  const f = new FormData();
  f.append('image', new Blob([Buffer.alloc(6e6)], { type: 'image/jpeg' }), 'a.jpg');
  const r = await fetch(base + '/upload', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + tok },
    body: f
  });
  assert.equal(r.status, 413);
});
t('GIF animado continua animado e bomba e recusada', async () => {
  const { optimizeImage } = require('../services/imageProcessor');
  const fr = async (c) =>
    sharp({ create: { width: 60, height: 40, channels: 3, background: c } })
      .png()
      .toBuffer();
  const gif = await sharp([await fr('red'), await fr('blue'), await fr('green')], {
    join: { animated: true }
  })
    .gif()
    .toBuffer();
  const o = await optimizeImage(gif, { mime: 'image/gif' });
  assert.equal((await sharp(o.buffer, { animated: true }).metadata()).pages, 3);
  const big = await sharp({ create: { width: 10000, height: 5000, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  await assert.rejects(optimizeImage(big, { mime: 'image/png' }));
});
t('E-mail: falha passageira tenta 3 vezes, definitiva 1', async () => {
  const st = global.setTimeout;
  const delays = [];
  global.setTimeout = (f, ms, ...a) => {
    if (ms >= 60000) {
      delays.push(ms);
      ms = 5;
    }
    return st(f, ms, ...a);
  };
  let n = 0;
  const orig = mailer.sendMail;
  mailer.sendMail = async () => {
    n++;
    throw Object.assign(Error('x'), { responseCode: 421 });
  };
  mailer.sendInBackground({ to: 'a' }, 't');
  await new Promise((r) => st(r, 80));
  assert.equal(n, 3);
  n = 0;
  mailer.sendMail = async () => {
    n++;
    throw Object.assign(Error('x'), { responseCode: 550 });
  };
  mailer.sendInBackground({ to: 'a' }, 't');
  await new Promise((r) => st(r, 40));
  assert.equal(n, 1);
  mailer.sendMail = orig;
  global.setTimeout = st;
});
t('Aviso de vencimento e reenviado na hora seguinte', async () => {
  const rr = require('../services/renewalReminder');
  const now = new Date();
  now.setUTCHours(15);
  d.subscription.activeUntil = new Date(+now + 864e5 * 3);
  d.subscription.payments = [
    { paymentId: '1', chargeDate: '2026-12-01', coveredUntil: d.subscription.activeUntil }
  ];
  d.subscription.status = 'active';
  const o = mailer.sendMail;
  let n = 0;
  mailer.sendMail = async () => {
    n++;
    if (n === 1) throw Error('rede');
  };
  await rr.runRenewalReminders(now);
  await rr.runRenewalReminders(now);
  await rr.runRenewalReminders(now);
  mailer.sendMail = o;
  assert.equal(n, 2, 'envios ' + n);
});

let server;
before(async () => {
  server = await start();
  base = server.url;
});
after(() => server.close());
for (const [name, run] of T) test(name, run);
