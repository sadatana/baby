// 授乳・おむつ・睡眠（お世話）の記録の計算（DOM 非依存）
// 記録: { id, childId, kind: 'feed' | 'diaper' | 'sleep', at: 開始（epoch ms）, end?: 終了,
//         method?: 'breast' | 'bottle', side?: 'L' | 'R', amountMl?, diaper?: 'pee' | 'poo' | 'both', note? }

export const CARE_KINDS = {
  feed: '授乳',
  diaper: 'おむつ',
  sleep: 'ねんね',
};

export const MILK_PRESETS = [40, 60, 80, 100, 120, 140, 160, 200];

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

// 端末の時計での、その日の 0 時〜翌日 0 時
export function dayRange(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(y, m - 1, d).getTime();
  return [start, new Date(y, m - 1, d + 1).getTime()];
}

export function localDateStr(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 途中の記録（終了していない授乳・ねんね）
export function activeCare(records, kind) {
  return records.filter((r) => r.kind === kind && r.end == null && (kind === 'sleep' || r.method === 'breast'))
    .sort((a, b) => b.at - a.at)[0] || null;
}

// [a0, a1) と [b0, b1) の重なり（ms）
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

// その日のまとめ。日をまたぐねんねは、その日に入っている分だけ数える。now は進行中の記録の終わりとして使う
export function daySummary(records, dateStr, now = Date.now()) {
  const [d0, d1] = dayRange(dateStr);
  const inDay = (r) => r.at >= d0 && r.at < d1;
  const feeds = records.filter((r) => r.kind === 'feed' && inDay(r));
  const diapers = records.filter((r) => r.kind === 'diaper' && inDay(r));
  const sleeps = records.filter((r) => r.kind === 'sleep');
  const sleepMs = sleeps.reduce((sum, r) => sum + overlap(r.at, r.end ?? Math.min(now, r.at + DAY), d0, d1), 0);
  return {
    feedCount: feeds.length,
    breastCount: feeds.filter((r) => r.method === 'breast').length,
    bottleCount: feeds.filter((r) => r.method === 'bottle').length,
    bottleMl: feeds.reduce((sum, r) => sum + (r.method === 'bottle' ? Number(r.amountMl) || 0 : 0), 0),
    pee: diapers.filter((r) => r.diaper === 'pee' || r.diaper === 'both').length,
    poo: diapers.filter((r) => r.diaper === 'poo' || r.diaper === 'both').length,
    diaperCount: diapers.length,
    sleepMinutes: Math.round(sleepMs / 60000),
  };
}

// 最後の記録（授乳なら開始時刻で比べる）
export function lastCare(records, kind) {
  return records.filter((r) => r.kind === kind).sort((a, b) => b.at - a.at)[0] || null;
}

// 「2時間10分前」
export function agoLabel(ms, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - ms) / 60000));
  if (min < 1) return 'たった今';
  if (min < 60) return `${min}分前`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return `${h}時間${m ? `${m}分` : ''}前`;
  return `${Math.floor(h / 24)}日前`;
}

export function durationLabel(minutes) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}分`;
  return `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}`;
}

// 一覧に表示する文言
export function careLabel(r) {
  if (r.kind === 'feed') {
    if (r.method === 'bottle') return `ミルク ${Number(r.amountMl) || 0}ml`;
    const side = r.side === 'L' ? '左' : r.side === 'R' ? '右' : '';
    const dur = r.end ? ` ${durationLabel((r.end - r.at) / 60000)}` : '';
    return `母乳${side ? `（${side}）` : ''}${dur}`;
  }
  if (r.kind === 'diaper') return { pee: 'おしっこ', poo: 'うんち', both: 'おしっこ・うんち' }[r.diaper] || 'おむつ';
  if (r.kind === 'sleep') return r.end ? `ねんね ${durationLabel((r.end - r.at) / 60000)}` : 'ねんね中';
  return '';
}
