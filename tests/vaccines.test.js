import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VACCINES, vaccineSchedule, nextVaccines, vaccineDoseId } from '../public/js/vaccines.js';

const child = { id: 'c1', birthDate: '2026-10-31' };

test('dose dates are counted from the birthday (month ends clamp)', () => {
  const s = vaccineSchedule(child, [], '2026-12-20');
  const dpt = s.find((x) => x.vaccine.id === 'dpt-ipv-hib');
  assert.equal(dpt.doses[0].from, '2026-12-31');
  assert.equal(dpt.doses[1].from, '2027-01-31');
  assert.equal(dpt.doses[2].from, '2027-02-28'); // 2月は28日まで
  assert.equal(s.find((x) => x.vaccine.id === 'bcg').doses[0].from, '2027-03-31');
  assert.deepEqual(vaccineSchedule({ id: 'x' }, [], '2026-12-20'), []);
});

test('status reflects records and today', () => {
  const recs = [
    { id: vaccineDoseId('c1', 'dpt-ipv-hib', 0), doneDate: '2027-01-05' },
    { id: vaccineDoseId('c1', 'pcv', 0), plannedDate: '2027-01-05' },
  ];
  const s = vaccineSchedule(child, recs, '2027-01-10');
  const get = (v, i) => s.find((x) => x.vaccine.id === v).doses[i].status;
  assert.equal(get('dpt-ipv-hib', 0), 'done');
  assert.equal(get('pcv', 0), 'planned');
  assert.equal(get('hepb', 0), 'due');
  assert.equal(get('bcg', 0), 'upcoming');
  assert.equal(vaccineSchedule(child, [], '2027-02-01').find((x) => x.vaccine.id === 'hepb').doses[0].status, 'overdue');
});

test('nextVaccines lists the earliest open dose per vaccine', () => {
  const recs = [{ id: vaccineDoseId('c1', 'dpt-ipv-hib', 0), doneDate: '2027-01-05' }];
  const next = nextVaccines(vaccineSchedule(child, recs, '2027-01-10'), 10);
  const dpt = next.find((d) => d.vaccine.id === 'dpt-ipv-hib');
  assert.equal(dpt.label, '2回目');
  assert.equal(new Set(next.map((d) => d.vaccine.id)).size, next.length);
  assert.ok(next[0].from <= next[next.length - 1].from);
});

test('vaccine data is well formed', () => {
  const ids = VACCINES.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const v of VACCINES) for (const d of v.doses) assert.ok(d.age[0] <= d.age[1], `${v.id} ${d.label}`);
  assert.ok(vaccineDoseId('3f2c9a1e-0000-4000-8000-000000000000', 'dpt-ipv-hib', 3).length < 100);
});
