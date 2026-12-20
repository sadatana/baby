// 赤ちゃんの名前の候補。表記・読み・由来を家族で書き出して比べる（子どもごと）

export const NAME_GENDERS = [
  ['boy', '男の子'],
  ['girl', '女の子'],
  ['any', 'どちらでも'],
];

// 一覧の絞り込み（「どちらでも」の候補は男の子・女の子のどちらにも出す）
export const NAME_FILTERS = [['all', 'すべて'], ['boy', '男の子'], ['girl', '女の子']];

export const NAME_STATUS = [
  ['candidate', '候補'],
  ['favorite', '有力'],
  ['decided', 'これに決定'],
];

// 読みはひらがなにそろえる（カタカナ・全角スペースを含む入力も受け付ける）
export function toHiragana(s) {
  return String(s ?? '')
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[\s\u3000]+/g, '')
    .trim();
}

// 読みがひらがな（と長音）だけか
export const isKanaReading = (s) => /^[\u3041-\u3096\u309d\u309eー]+$/.test(s || '');

export function fullName(surname, given) {
  const s = String(surname || '').trim();
  const g = String(given || '').trim();
  return s && g ? `${s} ${g}` : g;
}

/**
 * 候補を並べる。決定・有力を先に、その中は評価の高い順、家族のリアクションの多い順、登録の古い順。
 * likes: Map(id → リアクションの数)
 */
export function sortNames(list, likes = new Map()) {
  const rank = { decided: 0, favorite: 1, candidate: 2 };
  return [...list].sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2)
    || (b.rating || 0) - (a.rating || 0)
    || (likes.get(b.id) || 0) - (likes.get(a.id) || 0)
    || (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

export function filterNames(list, filter) {
  if (filter === 'boy' || filter === 'girl') return list.filter((n) => !n.gender || n.gender === 'any' || n.gender === filter);
  return list;
}

// 同じ読みの候補（漢字違い）の数。読み → 件数（2件以上のものだけ）
export function sameReadings(list) {
  const counts = new Map();
  for (const n of list) {
    const r = toHiragana(n.reading);
    if (r) counts.set(r, (counts.get(r) || 0) + 1);
  }
  for (const [k, v] of counts) if (v < 2) counts.delete(k);
  return counts;
}

export function nameSummary(list) {
  return {
    total: list.length,
    favorite: list.filter((n) => n.status === 'favorite').length,
    decided: list.filter((n) => n.status === 'decided'),
  };
}
