import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gearSummary, gearHighlights, parsePrice, formatYen, gearCategory, GEAR_CATEGORIES } from '../public/js/gear.js';

test('parsePrice accepts yen formats', () => {
  assert.equal(parsePrice('12,800円'), 12800);
  assert.equal(parsePrice('¥3980'), 3980);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('なし'), null);
  assert.equal(formatYen(12800), '12,800円');
});

test('gearSummary totals decided and bought items per category', () => {
  const s = gearSummary([
    { id: 'a', category: 'stroller', price: 50000, status: 'candidate', rating: 4 },
    { id: 'b', category: 'stroller', price: 40000, status: 'decided', rating: 3 },
    { id: 'c', category: 'carseat', price: 30000, status: 'bought' },
    { id: 'd', category: 'unknown', price: 1000, status: 'candidate' },
  ]);
  assert.equal(s.planned, 70000);
  assert.equal(s.spent, 30000);
  assert.deepEqual(s.byCategory.get('stroller').items.map((i) => i.id), ['b', 'a']);
  assert.equal(s.byCategory.get('stroller').done, true);
  assert.equal(s.byCategory.get('other').done, false);
  assert.equal(gearCategory('nope').id, 'other');
  assert.ok(GEAR_CATEGORIES.every((c) => ['before', 'after'].includes(c.phase)));
});

test('gearHighlights marks cheapest and best only when there is something to compare', () => {
  assert.deepEqual(gearHighlights([{ price: 3, rating: 5 }, { price: 2, rating: 4 }]), { cheapest: 2, best: 5 });
  assert.deepEqual(gearHighlights([{ price: 3, rating: 5 }]), { cheapest: null, best: null });
});
