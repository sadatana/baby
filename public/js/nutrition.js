// 妊娠中の食事と栄養の目安（参考情報）
// 出典:
//   厚生労働省「日本人の食事摂取基準（2025年版）」… 女性 18〜49 歳・身体活動レベル「ふつう」の値と妊婦の付加量
//   厚生労働省「妊産婦のための食事バランスガイド」… 料理区分ごとの「つ（SV）」と付加量
//   厚生労働省「これからママになるあなたへ（お魚について知っておいてほしいこと）」… 水銀を含む魚
// 数値は健康な人を対象にした目安です。医師・助産師から指示がある場合はそちらを優先してください。

import { trimesterOf } from './pregnancy.js';

export const NUTRITION_STAGES = [
  // [キー, 切り替えの表示, 見出しの表示]
  ['early', '初期', '初期（〜15週）'],
  ['middle', '中期', '中期（16〜27週）'],
  ['late', '後期', '後期（28週〜）'],
];

const STAGE_INDEX = { early: 0, middle: 1, late: 2 };

/** 妊娠週数から時期を返す（週数が分からないときは null） */
export function nutritionStageOf(week) {
  if (week == null || !Number.isFinite(week)) return null;
  return ['early', 'middle', 'late'][trimesterOf(Math.max(0, week)).index - 1];
}

// エネルギーの付加量（kcal/日）。非妊娠時はおよそ 2,000kcal（18〜29歳 1,950、30〜49歳 2,050）
export const ENERGY_BASE = 2000;
export const ENERGY_EXTRA = { early: 50, middle: 250, late: 450 };
// 付加量に相当する食べものの例
export const ENERGY_EXAMPLES = {
  early: 'みかん1個、または牛乳コップ半分くらい',
  middle: 'おにぎり1個とヨーグルト1個くらい',
  late: 'おにぎり1個・ゆで卵1個・牛乳コップ1杯・果物くらい',
};

/**
 * 1日にとりたい栄養素。base は非妊娠時、extra は [初期, 中期, 後期] の付加量
 * kind: 'rda' 推奨量 / 'ai' 目安量 / 'goal' 目標量
 */
export const NUTRIENTS = [
  {
    id: 'protein', name: 'たんぱく質', unit: 'g', base: 50, extra: [0, 5, 25], kind: 'rda',
    foods: '肉・魚・卵・大豆製品（豆腐・納豆）・乳製品',
    why: '赤ちゃんの体や胎盤、増える血液のもとになります。後期は特に多めに。',
  },
  {
    id: 'iron', name: '鉄', unit: 'mg', base: 6.0, extra: [2.5, 8.5, 8.5], kind: 'rda',
    foods: '赤身の肉・カツオ・マグロ（赤身）・あさり・小松菜・ほうれん草・納豆',
    why: '血液が増えるため貧血になりやすい時期です。ビタミンC（野菜・果物）と一緒にとると吸収されやすくなります。',
  },
  {
    id: 'folate', name: '葉酸', unit: 'µg', base: 240, extra: [0, 240, 240], kind: 'rda',
    foods: 'ブロッコリー・ほうれん草・枝豆・納豆・いちご・アボカド',
    why: '赤ちゃんの神経管の発達に大切です。妊娠を計画しているときから初期は、食事に加えてサプリメントなどで 1日 400µg をとることがすすめられています。',
  },
  {
    id: 'calcium', name: 'カルシウム', unit: 'mg', base: 650, extra: [0, 0, 0], kind: 'rda',
    foods: '牛乳・ヨーグルト・チーズ（加熱殺菌したもの）・小魚・豆腐・小松菜',
    why: '赤ちゃんの骨や歯をつくります。妊娠中は吸収がよくなるので付加量はありませんが、もともと不足しがちな栄養素です。',
  },
  {
    id: 'vitd', name: 'ビタミンD', unit: 'µg', base: 9.0, extra: [0, 0, 0], kind: 'ai',
    foods: '鮭・さんま・いわし・しらす・きのこ類・卵',
    why: 'カルシウムの吸収を助けます。適度に日光に当たることも大切です。',
  },
  {
    id: 'iodine', name: 'ヨウ素', unit: 'µg', base: 140, extra: [110, 110, 110], kind: 'rda',
    foods: '海藻（わかめ・のり）・魚介類',
    why: '赤ちゃんの甲状腺のはたらきに必要です。昆布やだしのとりすぎは逆効果なので、毎日大量にとるのは避けましょう。',
  },
  {
    id: 'fiber', name: '食物繊維', unit: 'g', base: 18, extra: [0, 0, 0], kind: 'goal',
    foods: '野菜・きのこ・海藻・いも・豆・玄米や麦ごはん',
    why: '妊娠中に起こりやすい便秘の予防に。水分も一緒にとりましょう。',
  },
  {
    id: 'salt', name: '食塩', unit: 'g', base: 6.5, extra: [0, 0, 0], kind: 'limit',
    foodsLabel: '減らすコツ', foods: '汁物は1日1杯、麺類の汁は残す、だし・香味野菜・酢で風味づけ',
    why: '妊娠高血圧症候群の予防のため、とりすぎに注意しましょう。',
  },
];

const KIND_LABEL = { rda: '推奨量', ai: '目安量', goal: '目標量', limit: '目標量' };

/** その時期の1日の量（表示用の文字列つき） */
export function nutrientAmount(n, stage) {
  const extra = n.extra[STAGE_INDEX[stage] ?? 0];
  const total = Math.round((n.base + extra) * 10) / 10;
  const fmt = (v) => (Number.isInteger(v) ? v.toLocaleString('ja-JP') : v.toFixed(1));
  let text;
  if (n.kind === 'limit') text = `${fmt(total)}${n.unit}未満`;
  else if (n.kind === 'goal') text = `${fmt(total)}${n.unit}以上`;
  else text = `${fmt(total)}${n.unit}`;
  return { total, extra, text, extraText: extra ? `+${fmt(extra)}` : '', kindLabel: KIND_LABEL[n.kind] };
}

/**
 * 食事バランスガイドの料理区分。base は非妊娠時の1日の「つ（SV）」、extra は [初期, 中期, 後期] の付加量
 */
export const FOOD_GROUPS = [
  { id: 'staple', name: '主食', base: [5, 7], extra: [0, 0, 1], unit: 'ごはん・パン・麺', serving: 'ごはん小盛り1杯・おにぎり1個・食パン1枚 = 1つ、うどん1杯 = 2つ' },
  { id: 'side', name: '副菜', base: [5, 6], extra: [0, 1, 1], unit: '野菜・きのこ・いも・海藻', serving: '野菜サラダ・おひたし・具だくさんの汁物 小鉢1皿 = 1つ、野菜炒め = 2つ' },
  { id: 'main', name: '主菜', base: [3, 5], extra: [0, 1, 1], unit: '肉・魚・卵・大豆', serving: '卵1個・冷奴・納豆1パック = 1つ、焼き魚1切れ = 2つ、ハンバーグ = 3つ' },
  { id: 'dairy', name: '牛乳・乳製品', base: [2, 2], extra: [0, 0, 1], unit: '', serving: '牛乳コップ半分・ヨーグルト1個・チーズ1かけ = 1つ、牛乳コップ1杯 = 2つ' },
  { id: 'fruit', name: '果物', base: [2, 2], extra: [0, 1, 1], unit: '', serving: 'みかん1個・りんご半分・バナナ1本 = 1つ' },
];

/** その時期の1日の「つ（SV）」 */
export function foodGroupServings(g, stage) {
  const extra = g.extra[STAGE_INDEX[stage] ?? 0];
  const [lo, hi] = [g.base[0] + extra, g.base[1] + extra];
  return { lo, hi, extra, text: lo === hi ? `${lo}つ` : `${lo}〜${hi}つ` };
}

// 三食の目安。1日の主食・副菜・主菜を3回に分けるイメージ
export const MEAL_PLAN = [
  {
    id: 'breakfast', name: '朝食', share: '1日の 1/4〜1/3',
    point: '主食だけで済ませず、卵・納豆・乳製品などのたんぱく質と、野菜か果物を1品足しましょう。',
    examples: [
      'ごはん・納豆・具だくさんの味噌汁（豆腐・わかめ・小松菜）・みかん',
      'トースト・ゆで卵・野菜スープ・ヨーグルトといちご',
      'おにぎり・ほうれん草入りの卵焼き・牛乳',
    ],
  },
  {
    id: 'lunch', name: '昼食', share: '1日の 1/3',
    point: '麺類や丼だけになりがちなときは、サラダやおひたしを1品追加。外食ならおかずの多い定食を選びましょう。',
    examples: [
      'ごはん・鮭の塩焼き・ひじきの煮物・ブロッコリーのごまあえ',
      '具だくさんのうどん（鶏肉・卵・ねぎ・青菜）・小松菜のおひたし',
      '鶏肉と野菜のサンドイッチ・野菜スープ・バナナ',
    ],
  },
  {
    id: 'dinner', name: '夕食', share: '1日の 1/3',
    point: '主食・主菜・副菜2品をそろえて。夜遅くなる日は揚げ物を控え、量も少し軽めに。',
    examples: [
      'ごはん・豚肉のしょうが焼き・キャベツのせん切り・かぼちゃの煮物・味噌汁',
      'ごはん・カツオの竜田揚げ・小松菜と油揚げの煮びたし・具だくさんの汁物',
      '麦ごはん・鶏肉と根菜の煮物・ほうれん草の白あえ・トマト',
    ],
  },
  {
    id: 'snack', name: '間食', share: '中期・後期の付加分に',
    point: 'お菓子より、ヨーグルト・果物・小さいおにぎり・チーズ・ナッツなどで不足分を補いましょう。',
    examples: [
      'ヨーグルトとバナナ',
      'おにぎり1個と牛乳',
      'さつまいも・チーズ・小魚アーモンド',
    ],
  },
];

// 時期ごとの食事のポイント
export const STAGE_TIPS = {
  early: [
    'つわりの間は、食べられるものを、食べられるときに少しずつで大丈夫です。水分はこまめにとりましょう。',
    'においが気になるときは、冷ましたごはんやおにぎり、果物、ゼリー、冷たい麺などが食べやすいことがあります。',
    '葉酸はサプリメントも上手に使いましょう（1日 400µg）。',
    '水分もとれない、体重が急に減る、ふらつくときは早めに産院へ相談を。',
  ],
  middle: [
    'つわりが落ち着いて食欲が増える時期です。体重の増え方に気をつけながら、主菜・副菜・果物を1つずつ増やしましょう。',
    '貧血になりやすくなります。赤身の肉・魚・青菜をこまめに。',
    '味の濃いおかずや甘い飲み物は控えめに。',
  ],
  late: [
    'おなかが大きくなり一度にたくさん食べにくくなるので、3食に間食を加えて分けて食べましょう。',
    'たんぱく質の必要量がいちばん多くなります。主菜を1品増やすイメージで。',
    '塩分を控えて、むくみや妊娠高血圧症候群を予防しましょう。',
  ],
};

// 気をつけたい食べもの
export const FOOD_CAUTIONS = [
  { level: 'avoid', title: 'アルコール', text: '量にかかわらず、妊娠中・授乳中は控えましょう。' },
  { level: 'avoid', title: '生肉・加熱不十分な肉、生ハム', text: 'トキソプラズマやリステリアの予防のため、中心までしっかり加熱しましょう。' },
  { level: 'avoid', title: '加熱殺菌していないナチュラルチーズ・スモークサーモン・肉や魚のパテ', text: 'リステリア菌に注意。加熱すれば食べられます。' },
  { level: 'care', title: 'キンメダイ・メカジキ・クロマグロ・メバチマグロ', text: '水銀を含むため、1回 80g として週1回まで。キダイ・マカジキ・ミナミマグロなどは週2回まで。ツナ缶・サケ・アジ・サバ・イワシなどは心配ありません。' },
  { level: 'care', title: 'レバー・うなぎ', text: 'ビタミンAのとりすぎに注意（特に妊娠初期）。毎日たくさん食べるのは避けましょう。' },
  { level: 'care', title: '昆布・昆布だし', text: 'ヨウ素が多いので、だしや昆布製品を毎日大量にとるのは控えめに。' },
  { level: 'care', title: 'カフェイン', text: 'コーヒーは1日1〜2杯程度まで。紅茶・緑茶・エナジードリンクにも含まれます。' },
  { level: 'care', title: '刺身・生卵・生の貝', text: '鮮度のよいものを。体調が悪いときや夏場は加熱したものを選ぶと安心です。' },
];

export const NUTRITION_SOURCES = [
  '厚生労働省「日本人の食事摂取基準（2025年版）」',
  '厚生労働省「妊娠前からはじめる妊産婦のための食生活指針」「妊産婦のための食事バランスガイド」',
  '厚生労働省「妊婦への魚介類の摂食と水銀に関する注意事項」',
];
