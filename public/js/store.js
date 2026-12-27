// localStorage を使ったデータ保存（データは端末内にのみ保存されます）
// 写真のファイル本体は容量が大きいため IndexedDB（media.js）に保存し、ここには情報だけを持つ。

const KEY = 'maternity-app:v1';
export const SCHEMA_VERSION = 2;

const newId = () => (globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export function newChild(fields = {}) {
  const now = Date.now();
  return {
    id: newId(),
    name: '',
    dueDate: '',
    birthDate: '',
    sex: '', // 'male' | 'female' | ''
    surname: '', // 名字と読み（名前の候補をフルネームで見るため）
    surnameReading: '',
    momWork: '', // ママの働き方 'leave'（産休・育休）| 'retire'（出産前に退職）。空なら leave
    retireDate: '', // ママの退職日（手続きリストの期限の目安を計算するため）
    birth: { lengthCm: null, weightG: null, headCm: null, chestCm: null },
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

export function defaultState() {
  const child = newChild();
  return {
    version: SCHEMA_VERSION,
    profile: { heightCm: null, preWeightKg: null }, // ママの情報
    // 赤ちゃん（複数の子どもに対応できる形で保存する）
    children: [child],
    activeChildId: child.id,
    // 赤ちゃんの記録。すべて { id, childId, date, ..., createdAt, updatedAt }
    fetalRecords: [], // { efwG, bpdMm, flMm, acMm, crlMm, fhrBpm, note, photoIds }
    growthRecords: [], // { heightCm, weightKg, headCm, chestCm, note, photoIds }
    milestones: [], // { templateId, title, note, photoIds }
    tasks: [], // 手続き・お金のチェックリスト { id, childId, tplId?|custom, title, group, where, amount, deadline, note, url, date, done, doneDate, hidden }（procedures.js）
    names: [], // 名前の候補 { id, childId, kanji, reading, gender, status, rating, meaning, proposer, note }（names.js）
    gear: [], // ベビー用品の候補 { id, category, name, maker, price, rating, status, link, features, note }（gear.js）
    vaccines: [], // 予防接種 { id: vaccineDoseId, vaccineId, dose, label, plannedDate, time, doneDate, skipped, note }（vaccines.js）
    care: [], // 授乳・おむつ・睡眠 { kind, at, end?, method?, side?, amountMl?, diaper?, note? }（care.js）
    appointments: [], // 健診・通院の予定 { title, time: 'HH:MM'|'', note, slot: 妊婦健診の週|null, done }
    media: [], // { id, childId, takenAt: 'YYYY-MM-DD', caption, width, height, createdAt, updatedAt }
    deleted: [], // 削除の記録 { type, id, at }（将来の同期で使う）
    // ママの記録（家族共有時は ownerId で記録した人を区別する）
    weights: [], // { id, date: 'YYYY-MM-DD', kg: number }
    journal: [], // { id, date: 'YYYY-MM-DD', mood, text, private?, createdAt }
    checks: {}, // チェックリストの完了状態 { key: true }
    checkups: {}, // 健診の受診済み { week: true }
    contractions: [], // { id, start: epochMs, end: epochMs|null }
    kicks: [], // { id, start: epochMs, end: epochMs|null, count }
    // 家族共有
    reactions: [], // { id, targetType, targetId, emoji }
    comments: [], // { id, targetType, targetId, text, createdAt }
    shares: [], // ママの記録の共有設定 { id: userId, weight, journal, labor }
  };
}

const arr = (v) => (Array.isArray(v) ? v : []);
// 古いデータには id がない記録があるため付ける（同期で記録を区別するため）
const withIds = (list) => arr(list).filter((r) => r && typeof r === 'object').map((r) => (r.id != null ? r : { ...r, id: newId() }));
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export function mergeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;

  // v1: 予定日・ニックネームは profile にあった → 子ども 1 人目へ移す
  let children = arr(raw.children).filter((c) => c && c.id)
    .map((c) => ({ ...newChild(), ...c, birth: { ...newChild().birth, ...obj(c.birth) } }));
  if (!children.length) {
    const p = obj(raw.profile);
    children = [newChild({ name: p.babyName || '', dueDate: p.dueDate || '' })];
  }
  const activeChildId = children.some((c) => c.id === raw.activeChildId) ? raw.activeChildId : children[0].id;
  const rawProfile = obj(raw.profile);

  return {
    ...base,
    version: SCHEMA_VERSION,
    profile: { heightCm: rawProfile.heightCm ?? null, preWeightKg: rawProfile.preWeightKg ?? null },
    children,
    activeChildId,
    fetalRecords: arr(raw.fetalRecords),
    growthRecords: arr(raw.growthRecords),
    milestones: arr(raw.milestones),
    appointments: arr(raw.appointments),
    care: arr(raw.care),
    vaccines: arr(raw.vaccines),
    gear: arr(raw.gear),
    names: arr(raw.names),
    tasks: arr(raw.tasks),
    media: arr(raw.media),
    deleted: arr(raw.deleted),
    weights: withIds(raw.weights),
    journal: withIds(raw.journal),
    checks: obj(raw.checks),
    checkups: obj(raw.checkups),
    contractions: withIds(raw.contractions),
    kicks: withIds(raw.kicks),
    reactions: arr(raw.reactions),
    comments: arr(raw.comments),
    shares: arr(raw.shares),
  };
}

export function load() {
  try {
    return mergeState(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return defaultState();
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clear() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 何もしない
  }
}

// 記録の追加・更新（同じ id があれば置き換える）
export function upsert(list, record) {
  const now = Date.now();
  const i = list.findIndex((r) => r.id === record.id);
  if (i >= 0) {
    list[i] = { ...list[i], ...record, updatedAt: now };
    return list[i];
  }
  const created = { id: newId(), createdAt: now, updatedAt: now, ...record };
  list.push(created);
  return created;
}

// 記録の削除（削除したことを deleted に残す）
export function remove(state, type, id) {
  const before = state[type].length;
  state[type] = state[type].filter((r) => r.id !== id);
  if (state[type].length !== before) state.deleted.push({ type, id, at: Date.now() });
}
