// Variações e adicionais: regras, preço e identificação no carrinho.
import { test } from 'node:test';
import assert from 'node:assert';
import * as o from '../src/utils/productOptions.js';

const p = {
  _id: 'p1',
  name: 'Pizza',
  price: 3000,
  compareAtPrice: 3500,
  optionGroups: [
    {
      _id: 'g1',
      name: 'Tamanho',
      min: 1,
      max: 1,
      options: [
        { _id: 'a', name: 'Média', price: 0 },
        { _id: 'b', name: 'Grande', price: 1000 }
      ]
    },
    {
      _id: 'g2',
      name: 'Adicionais',
      min: 0,
      max: 2,
      options: [
        { _id: 'c', name: 'Bacon', price: 500 },
        { _id: 'd', name: 'Cheddar', price: 300 },
        { _id: 'e', name: 'Ovo', price: 200 }
      ]
    }
  ]
};

test('opções do produto', () => {
  assert.equal(o.validateSelection(p, []), 'Escolha uma opção em "Tamanho".');
  assert.equal(o.validateSelection(p, ['b', 'c', 'd', 'e']), 'Escolha no máximo 2 em "Adicionais".');
  assert.equal(o.validateSelection(p, ['b', 'c']), null);
  assert.equal(o.unitPrice(p, ['b', 'c', 'd']), 4800);
  assert.equal(o.optionsLabel(p, ['d', 'b']), 'Grande, Cheddar');
  assert.equal(o.lineKey('p1', ['d', 'b']), o.lineKey('p1', ['b', 'd']));
  assert.equal(o.lineKey('p1', []), 'p1');
  assert.equal(o.hasPromo(p), true);
  assert.equal(o.hasPromo({ price: 3000, compareAtPrice: 0 }), false);
  assert.equal(o.groupRule(p.optionGroups[0]), 'Escolha 1');
  assert.equal(o.groupRule(p.optionGroups[1]), 'Opcional · até 2');
});
