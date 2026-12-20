import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, checkupSchedule } from '../public/js/pregnancy.js';
import {
  ageOf, formatAge, periodOf, gestAtBirth, photoMonthOf, photoMonthLabel, mergeSchedule, nextScheduled, buildTimeline, groupByPeriod, exifDate, MILESTONE_TEMPLATES,
} from '../public/js/growth.js';
import {
  fetalEfwAt, fetalEfwSd, infantPercentilesAt, percentileBand, INFANT_PERCENTILES, fetalMeasureRange, FETAL_LIMITS,
} from '../public/js/standards.js';
import { ticks, niceStep, lineChart } from '../public/js/charts.js';
import { mergeState, upsert, remove } from '../public/js/store.js';

const d = parseDate;

test('ageOf counts calendar months and days', () => {
  assert.deepEqual(
    (({ years, months, days, totalDays }) => ({ years, months, days, totalDays }))(ageOf(d('2026-01-15'), d('2026-03-10'))),
    { years: 0, months: 1, days: 23, totalDays: 54 },
  );
  assert.equal(ageOf(d('2026-01-15'), d('2026-01-14')), null);
  const a = ageOf(d('2026-01-31'), d('2026-03-01'));
  assert.equal(a.months, 1);
  assert.equal(a.days, 1);
  const y = ageOf(d('2025-05-20'), d('2026-07-20'));
  assert.equal(y.years, 1);
  assert.equal(y.months, 2);
  assert.equal(y.days, 0);
});

test('formatAge', () => {
  assert.equal(formatAge(ageOf(d('2026-01-15'), d('2026-01-15'))), '生後0日');
  assert.equal(formatAge(ageOf(d('2026-01-15'), d('2026-01-25'))), '生後10日');
  assert.equal(formatAge(ageOf(d('2026-01-15'), d('2026-03-15'))), '生後2ヶ月');
  assert.equal(formatAge(ageOf(d('2026-01-15'), d('2026-03-20'))), '生後2ヶ月5日');
  assert.equal(formatAge(ageOf(d('2025-01-15'), d('2026-04-01'))), '1歳2ヶ月');
});

test('periodOf switches from gestational week to age after birth', () => {
  const child = { dueDate: '2026-10-08', birthDate: '2026-10-01' };
  assert.equal(periodOf(child, '2026-03-01').label, '妊娠8週');
  assert.equal(periodOf(child, '2026-10-05').label, '生後0ヶ月');
  assert.equal(periodOf(child, '2026-12-05').label, '生後2ヶ月');
  assert.equal(periodOf(child, '2027-11-05').label, '1歳1ヶ月');
  assert.equal(periodOf({}, '2026-03-01').label, '2026年03月');
  assert.deepEqual(gestAtBirth(child), { week: 39, day: 0 });
});

test('timeline groups records, unattached photos and journal', () => {
  const s = mergeState({ profile: { dueDate: '2026-10-08' } });
  const id = s.children[0].id;
  s.children[0].birthDate = '2026-10-01';
  s.fetalRecords.push({ id: 'f1', childId: id, date: '2026-06-01', efwG: 900, photoIds: ['p1'] });
  s.growthRecords.push({ id: 'g1', childId: id, date: '2026-11-02', weightKg: 4.2, photoIds: [] });
  s.milestones.push({ id: 'm1', childId: id, date: '2026-05-01', title: '初めての胎動', templateId: 'first-kick' });
  s.media.push({ id: 'p1', childId: id, takenAt: '2026-06-01' }, { id: 'p2', childId: id, takenAt: '2026-11-02' },
    { id: 'p3', childId: 'other', takenAt: '2026-11-02' });
  s.journal.push({ id: 1, date: '2026-07-01', mood: '😊', text: 'hi' });
  const items = buildTimeline(s, id);
  assert.deepEqual(items.map((i) => i.kind), ['growth', 'photos', 'birth', 'journal', 'fetal', 'milestone']);
  assert.equal(items.find((i) => i.kind === 'photos').media.length, 1); // p1 は記録に添付、p3 は別の子
  assert.equal(buildTimeline(s, id, { includeJournal: false }).length, 5);
  const groups = groupByPeriod(s.children[0], items);
  assert.deepEqual(groups.map((g) => g.label), ['生後1ヶ月', '生後0ヶ月', '妊娠25週', '妊娠21週', '妊娠17週']);
});

test('milestone templates have unique ids', () => {
  const ids = MILESTONE_TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

function jpegWithExif(dateStr, littleEndian = true) {
  // SOI + APP1(Exif) + IFD0(ExifIFD pointer) + ExifIFD(DateTimeOriginal)
  const tiff = new DataView(new ArrayBuffer(8 + 18 + 18 + 20));
  const le = littleEndian;
  tiff.setUint16(0, le ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, le);
  tiff.setUint32(4, 8, le);
  tiff.setUint16(8, 1, le); // IFD0: 1 entry
  tiff.setUint16(10, 0x8769, le);
  tiff.setUint16(12, 4, le);
  tiff.setUint32(14, 1, le);
  tiff.setUint32(18, 26, le);
  tiff.setUint16(26, 1, le); // Exif IFD
  tiff.setUint16(28, 0x9003, le);
  tiff.setUint16(30, 2, le);
  tiff.setUint32(32, 20, le);
  tiff.setUint32(36, 44, le);
  [...dateStr].forEach((c, i) => tiff.setUint8(44 + i, c.charCodeAt(0)));
  const app1Len = 2 + 6 + tiff.byteLength;
  const out = new Uint8Array(4 + app1Len + 2);
  out.set([0xff, 0xd8, 0xff, 0xe1, app1Len >> 8, app1Len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  out.set(new Uint8Array(tiff.buffer), 12);
  out.set([0xff, 0xda], out.length - 2);
  return out.buffer;
}

test('exifDate reads DateTimeOriginal (both byte orders)', () => {
  assert.equal(exifDate(jpegWithExif('2026:05:04 10:20:30')), '2026-05-04');
  assert.equal(exifDate(jpegWithExif('2026:05:04 10:20:30', false)), '2026-05-04');
  assert.equal(exifDate(jpegWithExif('0000:00:00 00:00:00')), null);
  assert.equal(exifDate(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer), null);
  assert.equal(exifDate(new ArrayBuffer(1)), null);
});

test('fetal EFW standard interpolation', () => {
  const at18 = fetalEfwAt(18);
  assert.equal(at18.mean, 187);
  assert.equal(Math.round(at18.sd * 10) / 10, 30.3);
  const at21 = fetalEfwAt(21);
  assert.equal(at21.mean, (313 + 469) / 2);
  assert.ok(at21.low < at21.mean && at21.mean < at21.high);
  assert.equal(fetalEfwAt(17), null);
  assert.equal(fetalEfwAt(41), null);
  assert.equal(fetalEfwSd(40, 3125), 0);
});

test('infant percentiles use the Japanese R5 survey (母子手帳と同じ基準)', () => {
  // こども家庭庁「令和5年乳幼児身体発育調査」表1〜3 の値
  assert.deepEqual(infantPercentilesAt('weight', 'male', 0), [2.32, 2.58, 2.8, 3.06, 3.32, 3.56, 3.82]);
  assert.equal(infantPercentilesAt('weight', 'male', 1.5)[3], 4.8); // 0年1〜2月未満 → 1.5ヶ月
  assert.equal(infantPercentilesAt('weight', 'male', 15)[3], 9.66); // 1年0〜6月未満 → 15ヶ月
  assert.equal(infantPercentilesAt('length', 'female', 0)[3], 48.8);
  assert.equal(infantPercentilesAt('length', 'female', 75)[6], 123.2); // 6年0〜6月未満の 97 パーセンタイル
  assert.equal(infantPercentilesAt('head', 'female', 33)[0], 46); // 2年6〜12月未満
  assert.equal(infantPercentilesAt('head', 'male', 34), null); // 頭囲は 2歳半すぎまで
  assert.equal(infantPercentilesAt('weight', 'male', 76), null);
  const p30 = infantPercentilesAt('length', 'male', 30 / 30.4375); // 30日
  assert.equal(Math.round(p30[3] * 10) / 10, 53.4);
  for (const key of ['weight', 'length', 'head']) {
    for (const sex of ['male', 'female']) {
      const rows = INFANT_PERCENTILES[key][sex];
      assert.equal(rows[0].month, 0);
      assert.ok(rows.every((r, i) => i === 0 || r.month > rows[i - 1].month), `${key} ${sex} months`);
      for (const row of rows) {
        assert.ok(row.p.every((v, i) => i === 0 || v > row.p[i - 1]), `${key} ${sex} ${row.month}`);
      }
    }
  }
  assert.equal(INFANT_PERCENTILES.weight.male.length, 28);
  assert.equal(INFANT_PERCENTILES.length.female.length, 24);
  assert.equal(INFANT_PERCENTILES.head.male.length, 17);
  assert.equal(percentileBand('weight', 'female', 0, 3.0), '50〜75');
});

test('infant percentiles interpolate a registered table', () => {
  const saved = INFANT_PERCENTILES.weight.male;
  INFANT_PERCENTILES.weight.male = [
    { month: 0, p: [2, 2.5, 2.8, 3, 3.2, 3.5, 4] },
    { month: 2, p: [4, 4.5, 4.8, 5, 5.2, 5.5, 6] },
  ];
  try {
    assert.deepEqual(infantPercentilesAt('weight', 'male', 1), [3, 3.5, 3.8, 4, 4.2, 4.5, 5]);
    assert.equal(percentileBand('weight', 'male', 1, 4.1), '50〜75');
    assert.equal(percentileBand('weight', 'male', 1, 2), '3未満');
    assert.equal(percentileBand('weight', 'male', 1, 9), '97以上');
    assert.equal(infantPercentilesAt('weight', 'male', 3), null);
  } finally {
    INFANT_PERCENTILES.weight.male = saved;
  }
});

test('chart ticks and svg output', () => {
  assert.equal(niceStep(10, 5), 2);
  assert.equal(niceStep(3000, 5), 1000);
  assert.deepEqual(ticks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
  const svg = lineChart({
    label: 'a<b', xRange: [0, 10], yRange: [0, 100],
    series: [{ pts: [[1, 10, 'x&y'], [5, 50]] }],
    bands: [{ lower: [[0, 0], [10, 10]], upper: [[0, 20], [10, 30]] }],
  });
  assert.match(svg, /aria-label="a&lt;b"/);
  assert.match(svg, /<title>x&amp;y<\/title>/);
  assert.equal((svg.match(/class="dot"/g) || []).length, 2);
});

test('store migrates v1 profile into first child and tracks deletes', () => {
  const s = mergeState({ profile: { dueDate: '2026-10-08', babyName: 'まめ', heightCm: 158, preWeightKg: 50 } });
  assert.equal(s.version, 2);
  assert.equal(s.children[0].name, 'まめ');
  assert.equal(s.activeChildId, s.children[0].id);
  assert.deepEqual(s.profile, { heightCm: 158, preWeightKg: 50 });
  const again = mergeState(JSON.parse(JSON.stringify(s)));
  assert.equal(again.children[0].id, s.children[0].id);

  const r = upsert(s.growthRecords, { childId: s.children[0].id, date: '2026-11-01', weightKg: 4 });
  assert.ok(r.id && r.createdAt);
  upsert(s.growthRecords, { id: r.id, weightKg: 4.1 });
  assert.equal(s.growthRecords.length, 1);
  assert.equal(s.growthRecords[0].weightKg, 4.1);
  remove(s, 'growthRecords', r.id);
  assert.equal(s.growthRecords.length, 0);
  assert.equal(s.deleted[0].id, r.id);
});

test('photoMonthOf groups by pregnancy month, then by age in months', () => {
  const child = { dueDate: '2026-10-08', birthDate: '2026-10-01' };
  assert.deepEqual(photoMonthOf(child, '2026-03-01'), { phase: 'pregnancy', month: 3, key: 'p3' });
  assert.equal(photoMonthLabel(photoMonthOf(child, '2026-09-30')), '妊娠10ヶ月');
  assert.deepEqual(photoMonthOf(child, '2026-10-01'), { phase: 'baby', month: 0, key: 'b0' });
  assert.equal(photoMonthLabel(photoMonthOf(child, '2026-12-15')), '2ヶ月');
  assert.equal(photoMonthLabel(photoMonthOf(child, '2027-11-01')), '1歳1ヶ月');
  assert.equal(photoMonthOf({}, '2026-03-01'), null);
  assert.equal(photoMonthOf(child, '2025-12-01'), null);
});

test('fetal measurement ranges catch unit and digit mistakes', () => {
  const inRange = (key, week, v) => {
    const r = fetalMeasureRange(key, week);
    return v >= r[0] && v <= r[1];
  };
  assert.ok(inRange('bpdMm', 30, 76));
  assert.ok(!inRange('bpdMm', 30, 7.6)); // cm で入力した
  assert.ok(!inRange('bpdMm', 30, 760)); // 桁の間違い
  assert.ok(inRange('flMm', 20, 32));
  assert.ok(inRange('acMm', 36, 310));
  assert.ok(inRange('crlMm', 10, 31));
  assert.ok(inRange('efwG', 40, 3125));
  assert.ok(!inRange('efwG', 40, 312));
  assert.equal(fetalMeasureRange('crlMm', 20), null); // CRL は妊娠初期だけ
  assert.equal(fetalMeasureRange('bpdMm', 8), null);
  // 目安の範囲は、入力できる上限・下限の内側にある
  for (const key of Object.keys(FETAL_LIMITS)) {
    for (let w = 6; w <= 42; w += 0.5) {
      const r = fetalMeasureRange(key, w);
      if (!r) continue;
      assert.ok(r[0] >= FETAL_LIMITS[key].min && r[1] <= FETAL_LIMITS[key].max, `${key} ${w}週 ${r}`);
    }
  }
});

test('mergeSchedule: own dates replace estimates, custom appointments are merged by date', () => {
  const std = checkupSchedule(parseDate('2026-12-20')); // 34週 = 2026-11-08, 36週 = 2026-11-22
  const rows = mergeSchedule(std, [
    { id: 'a1', date: '2026-11-11', time: '10:30', slot: 34, note: '採血あり' },
    { id: 'a2', date: '2026-11-15', time: '', title: '歯科検診', slot: null },
    { id: 'a3', date: '2027-01-20', title: '1か月健診', slot: null, done: false },
  ], { 32: true });
  const r34 = rows.find((r) => r.slot === 34);
  assert.equal(r34.date, '2026-11-11');
  assert.equal(r34.time, '10:30');
  assert.equal(r34.title, `妊婦健診 第${r34.number}回`);
  assert.equal(rows.find((r) => r.slot === 36).date, null); // 未設定は目安のまま
  assert.ok(rows.find((r) => r.slot === 32).done);
  const order = rows.map((r) => r.key);
  assert.ok(order.indexOf('slot:34') < order.indexOf('appt:a2'));
  assert.ok(order.indexOf('appt:a2') < order.indexOf('slot:36'));
  assert.equal(order[order.length - 1], 'appt:a3');
  assert.equal(nextScheduled(rows, '2026-11-09').key, 'slot:34'); // 目安（11/8）ではなく自分の日付で判定
  assert.equal(nextScheduled(rows, '2026-11-12').key, 'appt:a2');
  assert.equal(nextScheduled(rows, '2027-02-01'), null);
});
