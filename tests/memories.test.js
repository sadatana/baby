import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthsBefore, onThisDay, monthlySequence } from '../public/js/memories.js';

test('monthsBefore clamps to month end', () => {
  assert.equal(monthsBefore('2026-12-20', 1), '2026-11-20');
  assert.equal(monthsBefore('2026-03-31', 1), '2026-02-28');
  assert.equal(monthsBefore('2027-01-15', 13), '2025-12-15');
});

test('onThisDay groups photos from the same day months and years ago', () => {
  const media = [
    { id: 'a', takenAt: '2026-11-20' },
    { id: 'b', takenAt: '2026-11-20' },
    { id: 'c', takenAt: '2025-12-20' },
    { id: 'd', takenAt: '2026-12-19' },
    { id: 'e', takenAt: '2026-06-20' },
  ];
  const g = onThisDay(media, '2026-12-20');
  assert.deepEqual(g.map((x) => [x.label, x.items.map((i) => i.id)]), [
    ['1か月前の今日', ['a', 'b']],
    ['6か月前の今日', ['e']],
    ['1年前の今日', ['c']],
  ]);
  assert.deepEqual(onThisDay([], '2026-12-20'), []);
});

test('monthlySequence orders pregnancy months before baby months', () => {
  const pmOf = (_c, d) => ({ '2026-01-01': { key: 'b2', phase: 'baby', month: 2 }, '2025-06-01': { key: 'p5', phase: 'pregnancy', month: 5 }, '2025-11-01': { key: 'b0', phase: 'baby', month: 0 } })[d];
  const seq = monthlySequence([
    { id: 'x', takenAt: '2026-01-01', monthly: true },
    { id: 'y', takenAt: '2025-06-01', monthly: true },
    { id: 'z', takenAt: '2025-11-01', monthly: true },
    { id: 'n', takenAt: '2025-11-01' },
  ], {}, pmOf);
  assert.deepEqual(seq.map((s) => s.media.id), ['y', 'z', 'x']);
});
