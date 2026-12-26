// Sugestões de campos: aprendem com a loja e servem para qualquer produto.
import { test } from 'node:test';
import assert from 'node:assert';
import { PRODUCT_TYPES, exampleFor, missingFields, storeFields } from '../src/components/admin/productFields.js';

test('campos usados na loja viram sugestão, dos mais usados para os menos', () => {
  const products = [
    { _id: '1', specs: [{ name: 'Casta', value: 'Malbec' }, { name: 'Safra', value: '2020' }] },
    { _id: '2', specs: [{ name: ' safra ', value: '2021' }, { name: '', value: 'x' }] },
    { _id: '3', specs: [{ name: 'Outro', value: 'y' }] },
    { _id: '4' }
  ];
  assert.deepEqual(storeFields(products, '3'), ['Safra', 'Casta']);
  assert.deepEqual(missingFields(['Safra', 'Casta'], [{ name: 'SAFRA' }]), ['Casta']);
  assert.deepEqual(storeFields(undefined, '1'), []);
});

test('o exemplo acompanha o tipo escolhido, e campo inventado não quebra', () => {
  const type = (id) => PRODUCT_TYPES.find((t) => t.id === id);
  assert.equal(exampleFor('Material', type('joia')), 'prata 925');
  assert.equal(exampleFor('Material', type('casa')), 'madeira maciça');
  assert.ok(exampleFor('Tecido'));
  assert.equal(exampleFor('Safra', type('comida')), '');
  for (const t of PRODUCT_TYPES) for (const [n, ex] of t.fields) assert.ok(n.length <= 40 && ex, `${t.id}/${n}`);
});
