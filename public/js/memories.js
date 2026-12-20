// ふりかえり: 「◯年前の今日」「◯か月前の今日」の写真と、月齢フォトのスライドショー用の並び

// YYYY-MM-DD の n か月前（月末はその月の最終日にそろえる）
export function monthsBefore(ds, n) {
  const [y, m, d] = ds.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 - n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/**
 * 今日と同じ日付の過去の写真・動画。
 * 戻り値: [{ key, label, date, items }]（新しい順。年単位 → 1〜11 か月前）
 */
export function onThisDay(media, todayStr, { maxYears = 10 } = {}) {
  const byDate = new Map();
  for (const m of media) {
    if (!m?.takenAt) continue;
    if (!byDate.has(m.takenAt)) byDate.set(m.takenAt, []);
    byDate.get(m.takenAt).push(m);
  }
  const groups = [];
  for (let n = 1; n <= 11; n++) {
    const date = monthsBefore(todayStr, n);
    if (byDate.has(date)) groups.push({ key: `m${n}`, label: `${n}か月前の今日`, date, items: byDate.get(date) });
  }
  for (let n = 1; n <= maxYears; n++) {
    const date = monthsBefore(todayStr, n * 12);
    if (byDate.has(date)) groups.push({ key: `y${n}`, label: `${n}年前の今日`, date, items: byDate.get(date) });
  }
  // 月末にそろえた日付が重なる（例: 3/31 の 1 か月前 = 2/28）場合は 1 つにまとめる
  const seen = new Set();
  return groups.filter((g) => (seen.has(g.date) ? false : seen.add(g.date)));
}

// 月齢フォト（monthly）を撮影順（おなか → 生まれてから）に並べる
export function monthlySequence(media, child, photoMonthOf) {
  const chosen = new Map();
  for (const m of media) {
    if (!m.monthly) continue;
    const pm = photoMonthOf(child, m.takenAt);
    if (pm) chosen.set(pm.key, { media: m, pm });
  }
  const order = (pm) => (pm.phase === 'pregnancy' ? pm.month : 100 + pm.month);
  return [...chosen.values()].sort((a, b) => order(a.pm) - order(b.pm));
}
