import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROC_TEMPLATE, PROC_GROUPS, buildTasks, taskStatus, procProgress, upcomingTasks, retireChecks, taskRecordId, sortByDue,
} from '../public/js/procedures.js';
import { parseDate } from '../public/js/pregnancy.js';

const child = { id: 'c1', dueDate: '2027-03-20', birthDate: '', retireDate: '2027-01-31' };

test('template ids are unique and every item belongs to a known group', () => {
  const ids = PROC_TEMPLATE.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  const groups = new Set(PROC_GROUPS.map((g) => g.id));
  for (const t of PROC_TEMPLATE) {
    assert.ok(groups.has(t.group), t.id);
    assert.ok(t.title && t.where, t.id);
    if (t.url) assert.match(t.url, /^https:\/\//);
    assert.match(taskRecordId('c1', t.id), /^[A-Za-z0-9._:-]{1,100}$/);
  }
});

test('deadlines are computed from due date, birth date and retirement date', () => {
  const tasks = buildTasks(child);
  const get = (id) => tasks.find((t) => t.tplId === id);
  // 出生届: 生まれる前は予定日から計算した目安
  assert.equal(get('birth-reg').due.toISOString().slice(0, 10), '2027-04-02');
  assert.ok(get('birth-reg').dueEstimated);
  // 失業給付の延長: 退職の翌日から30日を過ぎたら
  assert.equal(get('unemployment').due.toISOString().slice(0, 10), '2027-03-03');
  assert.equal(get('unemployment').dueKind, 'from');
  // 生まれたら生年月日から計算する
  const born = buildTasks({ ...child, birthDate: '2027-03-25' });
  assert.equal(born.find((t) => t.tplId === 'birth-reg').due.toISOString().slice(0, 10), '2027-04-07');
  assert.ok(!born.find((t) => t.tplId === 'birth-reg').dueEstimated);
  // 退職日がなければ期限は出さない
  assert.equal(buildTasks({ ...child, retireDate: '' }).find((t) => t.tplId === 'unemployment').due, null);
});

test('records override template text, done state and visibility; custom items are added', () => {
  const records = [
    { id: 'pt.c1.notify', childId: 'c1', tplId: 'notify', done: true, doneDate: '2026-10-01' },
    { id: 'pt.c1.dental', childId: 'c1', tplId: 'dental', hidden: true },
    { id: 'pt.c1.helper', childId: 'c1', tplId: 'helper', title: '産前産後ヘルパー（使わない予定）', date: '2027-02-01', note: null },
    { id: 'x1', childId: 'c1', custom: true, title: '会社の出産祝い金', group: 'papa', createdAt: 1 },
    { id: 'x2', childId: 'c1', custom: true, title: '謎', group: 'nope', createdAt: 2 },
  ];
  const tasks = buildTasks(child, records);
  const get = (id) => tasks.find((t) => t.id === id);
  assert.ok(get('pt.c1.notify').done);
  assert.ok(!get('pt.c1.notify').edited);
  assert.ok(get('pt.c1.dental').hidden);
  const helper = get('pt.c1.helper');
  assert.ok(helper.edited);
  assert.equal(helper.title, '産前産後ヘルパー（使わない予定）');
  assert.ok(helper.note.length > 0, 'null falls back to the template');
  assert.equal(helper.due.toISOString().slice(0, 10), '2027-02-01');
  assert.equal(get('x1').group, 'papa');
  assert.equal(get('x2').group, 'other');
  const p = procProgress(tasks);
  assert.equal(p.total, PROC_TEMPLATE.length - 1 + 2);
  assert.equal(p.done, 1);
});

test('checks from the old procedure list carry over until a record exists', () => {
  const tasks = buildTasks(child, [], { 'proc:出生届': true });
  assert.ok(tasks.find((t) => t.tplId === 'birth-reg').done);
  const undone = buildTasks(child, [{ id: 'pt.c1.birth-reg', tplId: 'birth-reg', done: false }], { 'proc:出生届': true });
  assert.ok(!undone.find((t) => t.tplId === 'birth-reg').done);
});

test('status and upcoming list', () => {
  const on = parseDate('2027-03-25');
  const t = (due, kind = 'by', done = false) => ({ due: parseDate(due), dueKind: kind, done, order: 0 });
  assert.equal(taskStatus(t('2027-03-20'), on), 'overdue');
  assert.equal(taskStatus(t('2027-04-01'), on), 'soon');
  assert.equal(taskStatus(t('2027-06-01'), on), 'later');
  assert.equal(taskStatus(t('2027-03-20', 'from'), on), 'open');
  assert.equal(taskStatus(t('2027-03-20', 'by', true), on), 'done');
  assert.equal(taskStatus({ due: null }, on), 'none');
  const tasks = buildTasks({ ...child, birthDate: '2027-03-25' });
  const next = upcomingTasks(tasks, on, 3);
  assert.equal(next.length, 3);
  assert.ok(next.every((x, i) => i === 0 || next[i - 1].due <= x.due));
  assert.ok(next.every((x) => x.due >= on || x.dueKind === 'by'));
  const sorted = sortByDue(tasks);
  assert.ok(sorted[0].due && !sorted.at(-1).due);
});

test('retirement checks for sickness/maternity allowance and the birth lump sum', () => {
  // 予定日 3/20 → 産前42日は 2/7 から。1/31 退職だと対象外
  assert.deepEqual(retireChecks(child).sickpay, { ok: false, from: '2027-02-07' });
  assert.equal(retireChecks({ ...child, dueDate: '2027-03-10' }).sickpay.ok, true);
  assert.deepEqual(retireChecks(child).lumpsum, { ok: true, until: '2027-07-31' });
  assert.equal(retireChecks({ ...child, dueDate: '2027-09-01' }).lumpsum.ok, false);
  assert.deepEqual(retireChecks({ ...child, retireDate: '' }), {});
});
