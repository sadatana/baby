import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySummary, activeCare, lastCare, agoLabel, durationLabel, careLabel, dayRange, localDateStr } from '../public/js/care.js';

const at = (s) => new Date(s).getTime(); // 端末（テスト実行環境）の時計での時刻

test('daySummary counts feeds, bottle amounts, diapers and sleep within the day', () => {
  const recs = [
    { kind: 'feed', method: 'breast', side: 'L', at: at('2026-12-20T06:00'), end: at('2026-12-20T06:15') },
    { kind: 'feed', method: 'bottle', amountMl: 80, at: at('2026-12-20T09:00') },
    { kind: 'feed', method: 'bottle', amountMl: 100, at: at('2026-12-20T12:00') },
    { kind: 'feed', method: 'bottle', amountMl: 60, at: at('2026-12-19T23:00') }, // 前の日
    { kind: 'diaper', diaper: 'pee', at: at('2026-12-20T07:00') },
    { kind: 'diaper', diaper: 'both', at: at('2026-12-20T10:00') },
    { kind: 'sleep', at: at('2026-12-19T22:00'), end: at('2026-12-20T02:00') }, // 日をまたぐ → 2 時間分
    { kind: 'sleep', at: at('2026-12-20T13:00'), end: at('2026-12-20T14:30') },
  ];
  const s = daySummary(recs, '2026-12-20');
  assert.equal(s.feedCount, 3);
  assert.equal(s.breastCount, 1);
  assert.equal(s.bottleMl, 180);
  assert.equal(s.pee, 2);
  assert.equal(s.poo, 1);
  assert.equal(s.diaperCount, 2);
  assert.equal(s.sleepMinutes, 210);
});

test('ongoing sleep counts up to now', () => {
  const recs = [{ kind: 'sleep', at: at('2026-12-20T20:00') }];
  assert.equal(daySummary(recs, '2026-12-20', at('2026-12-20T21:30')).sleepMinutes, 90);
  assert.ok(activeCare(recs, 'sleep'));
  assert.equal(activeCare([{ kind: 'feed', method: 'bottle', at: 1 }], 'feed'), null); // ミルクは進行中にならない
});

test('last record, labels and durations', () => {
  const recs = [{ kind: 'feed', method: 'bottle', amountMl: 80, at: 100 }, { kind: 'feed', method: 'breast', side: 'R', at: 200, end: 200 + 12 * 60000 }];
  assert.equal(lastCare(recs, 'feed').at, 200);
  assert.equal(careLabel(recs[0]), 'ミルク 80ml');
  assert.equal(careLabel(recs[1]), '母乳（右） 12分');
  assert.equal(careLabel({ kind: 'diaper', diaper: 'both' }), 'おしっこ・うんち');
  assert.equal(careLabel({ kind: 'sleep', at: 0 }), 'ねんね中');
  assert.equal(agoLabel(0, 30 * 1000), 'たった今');
  assert.equal(agoLabel(0, 130 * 60000), '2時間10分前');
  assert.equal(agoLabel(0, 3 * 24 * 3600 * 1000), '3日前');
  assert.equal(durationLabel(45), '45分');
  assert.equal(durationLabel(120), '2時間');
});

test('dayRange and localDateStr agree', () => {
  const [d0, d1] = dayRange('2026-12-20');
  assert.equal(localDateStr(d0), '2026-12-20');
  assert.equal(localDateStr(d1 - 1), '2026-12-20');
  assert.equal(localDateStr(d1), '2026-12-21');
});
