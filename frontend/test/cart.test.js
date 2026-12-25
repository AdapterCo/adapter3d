// Contas do carrinho: cupom, entrega e Pix. Valores em centavos.
import { test } from 'node:test';
import assert from 'node:assert';
import { applyCoupon } from '../src/utils/coupons.js';
import { deliveryQuote } from '../src/utils/delivery.js';
import { buildPixPayload, crc16, normalizePixKey } from '../src/utils/pix.js';

test('cupom: porcentagem, valor fixo, mínimo e código inválido', () => {
  const coupons = [
    { code: 'DEZ', type: 'percent', value: 10 },
    { code: 'CINCO', type: 'fixed', value: 500, minOrder: 3000 },
    { code: 'VELHO', type: 'percent', value: 50, active: false }
  ];
  assert.equal(applyCoupon(coupons, ' dez ', 4590).discount, 459);
  assert.equal(applyCoupon(coupons, 'CINCO', 3000).discount, 500);
  assert.match(applyCoupon(coupons, 'CINCO', 2999).error, /a partir de/);
  assert.ok(applyCoupon(coupons, 'VELHO', 4590).error);
  assert.ok(applyCoupon(coupons, 'NADA', 4590).error);
  // O desconto nunca passa do valor dos produtos.
  assert.equal(applyCoupon([{ code: 'X', type: 'fixed', value: 9000 }], 'X', 4000).discount, 4000);
});

test('entrega: taxa única, por bairro e frete grátis', () => {
  assert.equal(deliveryQuote({ deliveryFee: 700 }, null, 1000).fee, 700);
  const zones = { deliveryZones: [{ _id: 'c', name: 'Centro', fee: 500 }], freeDeliveryOver: 5000 };
  assert.equal(deliveryQuote(zones, null, 1000).needsZone, true);
  assert.equal(deliveryQuote(zones, 'c', 1000).fee, 500);
  assert.equal(deliveryQuote(zones, 'c', 1000).missingForFree, 4000);
  assert.equal(deliveryQuote(zones, 'c', 5000).fee, 0);
});

test('Pix copia e cola: valor, limites e verificação', () => {
  assert.equal(crc16('123456789'), '29B1'); // valor de referência do CRC16-CCITT
  const code = buildPixPayload({
    key: 'a@b.co',
    name: 'Pizzaria São João da Esquina Ltda',
    city: 'Rio',
    amount: 9882,
    txid: 'ZEK2'
  });
  assert.ok(code.includes('540598.82'));
  assert.ok(code.includes('5925Pizzaria Sao Joao da Esqu'));
  assert.equal(code.slice(-4), crc16(code.slice(0, -4)));
  assert.equal(normalizePixKey('529.982.247-25'), '52998224725');
  assert.equal(normalizePixKey('+55 (21) 99999-9999'), '+5521999999999');
});
