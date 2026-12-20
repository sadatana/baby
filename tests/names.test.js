import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toHiragana, isKanaReading, fullName, sortNames, filterNames, sameReadings, nameSummary } from '../public/js/names.js';

test('readings are normalized to hiragana', () => {
  assert.equal(toHiragana('ハルト'), 'はると');
  assert.equal(toHiragana(' ゆ い　な '), 'ゆいな');
  assert.equal(toHiragana('ユーマ'), 'ゆーま');
  assert.ok(isKanaReading('ゆーま'));
  assert.ok(!isKanaReading('yuma'));
  assert.ok(!isKanaReading(''));
});

test('fullName joins surname and given name only when both exist', () => {
  assert.equal(fullName('田中', '陽翔'), '田中 陽翔');
  assert.equal(fullName('', '陽翔'), '陽翔');
  assert.equal(fullName('田中', ''), '');
});

test('sortNames puts decided and favorites first, then rating and family likes', () => {
  const list = [
    { id: 'a', status: 'candidate', rating: 5, createdAt: 1 },
    { id: 'b', status: 'favorite', rating: 3, createdAt: 2 },
    { id: 'c', status: 'favorite', rating: 3, createdAt: 3 },
    { id: 'd', status: 'decided', rating: 0, createdAt: 4 },
    { id: 'e', status: 'candidate', rating: 5, createdAt: 0 },
  ];
  const likes = new Map([['c', 2], ['a', 1]]);
  assert.deepEqual(sortNames(list, likes).map((n) => n.id), ['d', 'c', 'b', 'a', 'e']);
});

test('filterNames keeps gender-neutral names in both lists', () => {
  const list = [{ id: 1, gender: 'boy' }, { id: 2, gender: 'girl' }, { id: 3, gender: 'any' }, { id: 4 }];
  assert.deepEqual(filterNames(list, 'boy').map((n) => n.id), [1, 3, 4]);
  assert.deepEqual(filterNames(list, 'girl').map((n) => n.id), [2, 3, 4]);
  assert.equal(filterNames(list, 'all').length, 4);
});

test('sameReadings finds readings shared by several spellings', () => {
  const m = sameReadings([{ reading: 'はると' }, { reading: 'ハルト' }, { reading: 'ゆい' }, { reading: '' }]);
  assert.deepEqual([...m], [['はると', 2]]);
});

test('nameSummary counts favorites and decided names', () => {
  const s = nameSummary([{ status: 'favorite' }, { status: 'decided', kanji: '陽翔' }, { status: 'candidate' }]);
  assert.equal(s.total, 3);
  assert.equal(s.favorite, 1);
  assert.equal(s.decided.length, 1);
});
