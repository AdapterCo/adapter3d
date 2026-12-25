// A chave secreta do Mercado Pago nunca sai do servidor.
const { test } = require('node:test');
const { start, mp } = require('./support/harness');
const assert = require('node:assert');
const good = 'APP_USR-0a1b2c3d-1111-2222-3333-0123456789ab';
const secret = 'APP_USR-' + '1'.repeat(16) + '-010101-' + 'a'.repeat(32) + '-123456789'; // ficticio, formato de access token
test('só publica a Public Key em formato válido', async () => {
  const server = await start();
  const b = server.url;
  let n = 0;
  const body = () => ({
    profileType: 'menu',
    name: 'L',
    slug: 'loja-g' + ++n,
    email: 'g' + n + '@ex.com',
    password: '12345678',
    phone: '21999999999',
    acceptTerms: true,
    tier: 30,
    shipping: { postalCode: '20000000', street: 'R', number: '1', district: 'B', city: 'Rio', state: 'RJ' }
  });
  const post = async (p, x) => {
    const r = await fetch(b + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(x)
    });
    return { s: r.status, t: await r.text() };
  };
  const logs = [];
  const ce = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  for (const [k, want] of [
    [good, good],
    ['  ' + good + ' ', good],
    [secret, ''],
    ['', ''],
    ['lixo', ''],
    [good + secret, ''],
    ['TEST-' + secret.slice(8), '']
  ]) {
    process.env.MP_PUBLIC_KEY = k;
    logs.length = 0;
    mp.warnPublicKey();
    const pr = await (await fetch(b + '/billing/prices')).text();
    assert(!pr.includes('publicKey') && !pr.includes('APP_USR'));
    const c = await post('/billing/checkout/check', body());
    assert.equal(c.s, 200, c.t);
    assert.equal(JSON.parse(c.t).publicKey, want);
    assert.equal(
      logs.some((l) => l.startsWith('ERRO: MP_PUBLIC_KEY')),
      !!k.trim() && !want
    );
    assert(!logs.join().includes(k.trim() || '###'));
    if (!want) {
      const d = await post('/billing/checkout/card', { ...body(), card: {} });
      assert.equal(d.s, 503);
      const px = await post('/billing/checkout/pix', body());
      assert.equal(px.s, 201, px.t);
      assert(!px.t.includes('APP_USR'));
    }
  }
  console.error = ce;
  server.close();
});
