// 予防接種のスケジュール（日本の定期接種と主な任意接種の「標準的な時期」の目安。DOM 非依存）
// ※実際の接種時期・ワクチンの種類は、お住まいの自治体の案内とかかりつけ医の指示を優先してください。
//   出典の確認と更新の手順は docs/reference-values.md
// age: [開始の月齢, 終わりの月齢]（標準的な接種期間の目安）。after: 前の回からの間隔（月）の目安
export const VACCINES = [
  {
    id: 'dpt-ipv-hib', name: '五種混合', kind: 'routine',
    note: 'ジフテリア・百日せき・破傷風・ポリオ・ヒブ。2024年3月以前に四種混合とヒブで始めた場合は、そのワクチンで続けます。',
    doses: [
      { label: '1回目', age: [2, 3] },
      { label: '2回目', age: [3, 4] },
      { label: '3回目', age: [4, 5] },
      { label: '追加', age: [12, 18], note: '3回目から6〜18か月あけて' },
    ],
  },
  {
    id: 'pcv', name: '小児用肺炎球菌', kind: 'routine',
    doses: [
      { label: '1回目', age: [2, 3] },
      { label: '2回目', age: [3, 4] },
      { label: '3回目', age: [4, 5] },
      { label: '追加', age: [12, 15] },
    ],
  },
  {
    id: 'hepb', name: 'B型肝炎', kind: 'routine',
    doses: [
      { label: '1回目', age: [2, 3] },
      { label: '2回目', age: [3, 4] },
      { label: '3回目', age: [7, 9] },
    ],
  },
  {
    id: 'rota', name: 'ロタウイルス', kind: 'routine',
    note: '飲むワクチン。1回目は生後14週6日までに。ワクチンの種類により2回または3回です。',
    doses: [
      { label: '1回目', age: [2, 3] },
      { label: '2回目', age: [3, 4] },
      { label: '3回目（5価のみ）', age: [4, 5], optionalDose: true },
    ],
  },
  {
    id: 'bcg', name: 'BCG', kind: 'routine', note: '結核。1歳になるまでに。',
    doses: [{ label: '1回', age: [5, 8] }],
  },
  {
    id: 'mr', name: 'MR（麻しん風しん）', kind: 'routine',
    doses: [
      { label: '1期', age: [12, 13], note: '1歳になったらできるだけ早く' },
      { label: '2期', age: [60, 72], note: '小学校入学前の1年間（年長）' },
    ],
  },
  {
    id: 'varicella', name: '水痘（みずぼうそう）', kind: 'routine',
    doses: [
      { label: '1回目', age: [12, 15] },
      { label: '2回目', age: [18, 24], note: '1回目から6〜12か月あけて' },
    ],
  },
  {
    id: 'je', name: '日本脳炎', kind: 'routine',
    doses: [
      { label: '1期 1回目', age: [36, 37] },
      { label: '1期 2回目', age: [36, 38], note: '1回目から6〜28日あけて' },
      { label: '1期 追加', age: [48, 49] },
    ],
  },
  {
    id: 'mumps', name: 'おたふくかぜ', kind: 'optional', note: '任意接種（費用は自己負担。助成のある自治体もあります）。',
    doses: [
      { label: '1回目', age: [12, 15] },
      { label: '2回目', age: [60, 72] },
    ],
  },
];

export function vaccineDoseId(childId, vaccineId, index) {
  return `vx.${childId}.${vaccineId}.${index}`;
}

function addMonths(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/**
 * 子どもの予防接種の一覧。records: その子の vaccine 記録 [{ id, plannedDate?, doneDate?, note? }]
 * 戻り値: [{ vaccine, doses: [{ id, label, from, to, plannedDate, doneDate, note, status }] }]
 *   status: 'done' | 'planned' | 'due'（目安の時期に入った）| 'overdue'（目安を過ぎた）| 'upcoming' | 'skipped'
 */
export function vaccineSchedule(child, records, todayStr) {
  if (!child?.birthDate) return [];
  const byId = new Map(records.map((r) => [r.id, r]));
  return VACCINES.map((v) => ({
    vaccine: v,
    doses: v.doses.map((dose, i) => {
      const id = vaccineDoseId(child.id, v.id, i);
      const r = byId.get(id) || {};
      const from = addMonths(child.birthDate, dose.age[0]);
      const to = addMonths(child.birthDate, dose.age[1]);
      let status = 'upcoming';
      if (r.doneDate) status = 'done';
      else if (r.skipped) status = 'skipped';
      else if (r.plannedDate) status = 'planned';
      else if (todayStr > to) status = 'overdue';
      else if (todayStr >= from) status = 'due';
      return { id, label: dose.label, note: dose.note || '', optionalDose: !!dose.optionalDose, from, to, plannedDate: r.plannedDate || '', doneDate: r.doneDate || '', memo: r.note || '', status };
    }),
  }));
}

// 次に受ける（または予約する）とよい接種。予定が入っているものは予定日順、なければ目安の時期順
export function nextVaccines(schedule, limit = 3) {
  const open = schedule.flatMap((s) => s.doses.filter((d) => !d.optionalDose && ['planned', 'due', 'overdue', 'upcoming'].includes(d.status))
    .map((d) => ({ ...d, vaccine: s.vaccine })));
  // 同じワクチンは一番早い回だけ
  const first = new Map();
  for (const d of open) if (!first.has(d.vaccine.id)) first.set(d.vaccine.id, d);
  return [...first.values()]
    .sort((a, b) => (a.plannedDate || a.from).localeCompare(b.plannedDate || b.from))
    .slice(0, limit);
}
