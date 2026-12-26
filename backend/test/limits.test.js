// Limites de tentativas e de tamanho dos campos (sem banco: a validação do
// Mongoose recusa antes de consultar).
const { test } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const rateLimit = require('../middleware/rateLimit');
const User = require('../models/User');
const { messageFor } = require('../utils/saveErrors');

test('failuresOnly: acertos não gastam a cota, erros sim', async () => {
  const app = express();
  app.get('/:s', rateLimit({ windowMs: 60000, max: 3, message: 'x', failuresOnly: true }), (req, res) =>
    setTimeout(() => res.status(Number(req.params.s)).end(), 5)
  );
  const server = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  const get = (s) => fetch(`http://127.0.0.1:${server.address().port}/${s}`).then((r) => r.status);
  try {
    for (let i = 0; i < 10; i++) assert.equal(await get(200), 200);
    const burst = await Promise.all(Array.from({ length: 8 }, () => get(404)));
    assert.equal(burst.filter((s) => s === 404).length, 3, 'pedidos simultâneos não escapam');
    assert.equal(await get(200), 429);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

const reject = async (set) => {
  const err = await User.findOneAndUpdate({ id: 'x' }, { $set: set }, { runValidators: true }).then(
    () => null,
    (e) => e
  );
  return messageFor(err);
};
const coupon = (type, value) => ({ orderSettings: { coupons: [{ code: 'PROMO', type, value }] } });

test('campos exagerados são recusados com mensagem clara', async () => {
  const link = { title: 'x', url: 'https://a.b' };
  assert.match(await reject({ customLinks: Array(51).fill(link) }), /50 links/);
  assert.match(await reject({ customLinks: [{ ...link, title: 'a'.repeat(101) }] }), /longo demais em: links/);
  assert.match(await reject({ name: 'a'.repeat(121) }), /longo demais em: nome/);
  assert.match(await reject({ pet: { name: 'a'.repeat(121) } }), /longo demais em: dados do pet/);
  assert.match(await reject(coupon('percent', 500)), /100%/);
});

test('página do produto: vídeo de outro site e listas grandes são recusados', async () => {
  const one = (extra) => ({ products: [{ name: 'Moto', ...extra }] });
  for (const url of ['https://evil.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://www.instagram.com/loja/'])
    assert.match(await reject(one({ video: url })), /YouTube ou do Instagram/, url);
  assert.match(await reject(one({ gallery: Array.from({ length: 9 }, (_, i) => `https://a.b/${i}`) })), /9 fotos/);
  assert.match(await reject(one({ specs: Array(21).fill({ name: 'a', value: 'b' }) })), /20 linhas/);
  assert.match(await reject(one({ specs: [{ name: 'a', value: 'b'.repeat(121) }] })), /ficha técnica/);
  const ok = one({ video: 'https://youtu.be/dQw4w9WgXcQ?si=x', gallery: ['https://a.b/1'], specs: [{ name: 'a', value: 'b' }] });
  assert.equal(new User({ id: 'x', email: 'e', password: 'p', slug: 's', profileType: 'storefront', ...ok }).validateSync(), undefined);
});

test('valores normais continuam valendo', () => {
  for (const x of [coupon('percent', 100), coupon('fixed', 5000), { customLinks: Array(50).fill({ title: 'x', url: 'https://a.b' }) }])
    assert.equal(new User({ id: 'x', email: 'e', password: 'p', slug: 's', profileType: 'menu', ...x }).validateSync(), undefined);
});
