// ベビー用品の比較リスト。分類と「選ぶときのポイント」だけを持ち、商品の情報（メーカー・価格など）は家族が入力する

export const GEAR_PHASES = [
  ['before', '出産前にそろえる'],
  ['after', '生まれてから'],
];

export const GEAR_CATEGORIES = [
  { id: 'carseat', phase: 'before', name: 'チャイルドシート', tips: '退院の日から必要です。新生児から使えるか、取り付け方式（ISOFIX かシートベルトか）が車に合うか、安全基準（R129 など）を確認しましょう。' },
  { id: 'stroller', phase: 'before', name: 'ベビーカー', tips: 'A型（生後1か月ごろから）かB型（7か月ごろから）か。重さ、たたんだ大きさ、段差での押しやすさ、玄関や車への収まりを比べましょう。' },
  { id: 'carrier', phase: 'before', name: '抱っこひも', tips: '新生児から使えるか（インサートが必要か）、一人で着けられるか、腰ベルトの支え、洗えるかを比べましょう。' },
  { id: 'bed', phase: 'before', name: 'ベビーベッド・布団', tips: 'かための敷き布団で、掛け物は軽く。置き場所の広さ、高さ調整、レンタルにするかも検討しましょう。' },
  { id: 'clothes', phase: 'before', name: '肌着・ウェア', tips: '短肌着・コンビ肌着を中心に、季節と生まれ月に合わせて。サイズは 50〜60。すぐ大きくなるので少なめから。' },
  { id: 'diaper', phase: 'before', name: 'おむつ・おしりふき', tips: '新生児用は買いすぎないように。肌に合うかは使ってみないと分からないので、小さいパックで試すのがおすすめです。' },
  { id: 'feeding', phase: 'before', name: '哺乳びん・授乳用品', tips: '素材（ガラス・プラスチック）、乳首のサイズ、消毒の方法（薬液・電子レンジ・煮沸）を比べましょう。授乳クッションも便利です。' },
  { id: 'bath', phase: 'before', name: '沐浴用品', tips: 'ベビーバスは使う期間が短いので、置き場所や空気で膨らむタイプ・レンタルも検討を。湯温計、ガーゼ、ベビーソープも。' },
  { id: 'care', phase: 'before', name: 'ケア用品', tips: 'ベビー用つめ切り、綿棒、保湿剤、体温計、鼻吸い器など。' },
  { id: 'bouncer', phase: 'after', name: 'バウンサー・ハイローチェア', tips: '使える月齢・体重、リクライニング、持ち運びやすさ、電動か手動かを比べましょう。' },
  { id: 'weaning', phase: 'after', name: '離乳食グッズ', tips: '生後5〜6か月ごろから。食器、スプーン、調理セット、ベビーチェア（足が床や足置きにつくもの）など。' },
  { id: 'safety', phase: 'after', name: 'ベビーゲート・安全グッズ', tips: 'はいはい・つかまり立ちのころまでに。階段や台所の入口の幅、取り付け方法（突っ張り・ねじ止め）を確認しましょう。' },
  { id: 'toys', phase: 'after', name: 'おもちゃ・絵本', tips: '月齢に合ったものを。口に入れても安全な素材か、誤飲しない大きさか（直径 4cm 程度より大きいもの）を確認しましょう。' },
  { id: 'other', phase: 'after', name: 'そのほか', tips: '' },
];

export const GEAR_STATUS = [
  ['candidate', '候補'],
  ['decided', 'これに決定'],
  ['bought', '購入済み'],
];

export const gearCategory = (id) => GEAR_CATEGORIES.find((c) => c.id === id) || GEAR_CATEGORIES[GEAR_CATEGORIES.length - 1];

// 価格の入力（「12,800円」「¥12800」など）を数値に
export function parsePrice(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export const formatYen = (n) => (n == null ? '' : `${n.toLocaleString('ja-JP')}円`);

/**
 * 分類ごとのまとめ。items: [{ category, price, status, rating }]
 * 戻り値: { byCategory: Map(id → { items, chosen, done }), planned, spent }
 *   chosen: 決定・購入済みの商品（1つ以上あれば、その分類は決まっている）
 *   planned: 決定・購入済みの合計、spent: 購入済みの合計
 */
export function gearSummary(items) {
  const byCategory = new Map();
  let planned = 0;
  let spent = 0;
  for (const it of items) {
    const id = gearCategory(it.category).id;
    if (!byCategory.has(id)) byCategory.set(id, { items: [], chosen: [], done: false });
    const g = byCategory.get(id);
    g.items.push(it);
    if (it.status === 'decided' || it.status === 'bought') {
      g.chosen.push(it);
      planned += it.price || 0;
      if (it.status === 'bought') spent += it.price || 0;
    }
  }
  for (const g of byCategory.values()) {
    g.done = g.chosen.length > 0;
    // 決定・購入済みを先に、その中は評価の高い順、価格の安い順
    const rank = { bought: 0, decided: 1, candidate: 2 };
    g.items.sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2) || (b.rating || 0) - (a.rating || 0)
      || (a.price ?? Infinity) - (b.price ?? Infinity));
  }
  return { byCategory, planned, spent };
}

// 比較表の「いちばん安い」「評価がいちばん高い」の印
export function gearHighlights(items) {
  const prices = items.map((i) => i.price).filter((p) => p != null);
  const ratings = items.map((i) => i.rating || 0).filter((r) => r > 0);
  return {
    cheapest: items.length > 1 && prices.length > 1 ? Math.min(...prices) : null,
    best: items.length > 1 && ratings.length > 1 ? Math.max(...ratings) : null,
  };
}
