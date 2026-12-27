// 妊娠・出産の手続きとお金のチェックリスト（横浜市在住向けのひな形 + 家族が自由に編集・追加できる項目）
//   - ママの働き方（産休・育休をとる／出産前に退職する）で、表示する項目と説明が変わる（plan・variants）
//   - ひな形（PROC_TEMPLATE）は id を持ち、編集・完了・非表示は record（type: task）に保存して上書きする
//   - 家族が追加した項目は custom: true の record
//   - 期限の目安は「出産予定日」「生まれた日（まだなら予定日）」「ママの退職日」からの日数で計算する
// 制度の内容は 2026年12月時点の横浜市・国の公表情報をもとにしています。変更されることがあるため、各窓口で確認してください。

import { parseDate, formatDate, addDays, diffDays } from './pregnancy.js';

export const PROC_GROUPS = [
  { id: 'pregnancy', label: '妊娠中（横浜市）' },
  { id: 'retire', label: 'ママの退職の前後', labels: { leave: 'ママの勤務先（産休・育休）' } },
  { id: 'payment', label: '出産費用（カード払い）と還付・助成金' },
  { id: 'birth', label: '生まれてすぐ（14日以内）' },
  { id: 'postpartum', label: '産後〜1年' },
  { id: 'papa', label: 'パパの勤務先' },
  { id: 'tax', label: '税金（翌年の確定申告）' },
  { id: 'other', label: 'そのほか' },
];

// ママの働き方
export const PROC_PLANS = [
  ['leave', '産休・育休'],
  ['retire', '出産前に退職'],
];
export const planOf = (child) => (child?.momWork === 'retire' ? 'retire' : 'leave');
export const groupLabel = (g, plan) => g.labels?.[plan] || g.label;

export const PROC_BASES = {
  due: '出産予定日',
  birth: '生まれた日',
  retire: '退職日',
};

const Y = 'https://www.city.yokohama.lg.jp/kosodate-kyoiku/oyakokenko';

/**
 * ひな形。
 *   when: { base: 'due'|'birth'|'retire', days, kind: 'by'(までに)|'from'(から) }
 *   legacy: 以前の手続きリストの項目名（チェック済みを引き継ぐ）
 *   plan: その働き方のときだけ表示する（なければ両方）
 *   variants: { leave: {...} } 働き方ごとに差し替える内容
 */
export const PROC_TEMPLATE = [
  // ---- 妊娠中（横浜市） ----
  { id: 'notify', group: 'pregnancy', title: '妊娠届・母子健康手帳の受け取り', where: '区役所こども家庭支援課',
    note: '妊婦健診の補助券（14回分）、妊婦歯科健診・産婦健診・新生児聴覚検査・1か月児健診の受診券も一緒にもらえます。',
    legacy: '妊娠届の提出・母子健康手帳の受け取り' },
  { id: 'support1', group: 'pregnancy', title: '妊婦のための支援給付（1回目）', where: 'パマトコ（電子申請）', amount: '5万円',
    deadline: '心拍確認から2年以内',
    note: '妊娠届のときに区役所で申請方法を案内されます。振込は申請から約3か月後。',
    url: `${Y}/teate/syussankosodateouen.html`, legacy: '妊婦のための支援給付・面談' },
  { id: 'checkup-tickets', group: 'pregnancy', title: '妊婦健診で補助券を使う', where: '産院', amount: '14回分（多胎は5回追加）',
    note: '健診のたびに補助券を出します。里帰りなどで使えなかった分は、後から払い戻しを申請できます（産後〜1年を参照）。',
    url: `${Y}/shido/kenshin/ninpukenshin.html` },
  { id: 'checkup-extra', group: 'pregnancy', title: '妊婦健診費用の追加助成（5万円）', where: 'パマトコ（妊婦本人が申請）', amount: '5万円',
    deadline: '出産（妊娠の終了）まで', when: { base: 'due', days: 0, kind: 'by' },
    note: '補助券に上乗せの助成です。出産後は申請できないので、健診を1回受けたら早めに申請しましょう。振込は2〜3か月後。',
    url: `${Y}/teate/ninpukenshinjosei.html` },
  { id: 'dental', group: 'pregnancy', title: '妊婦歯科健診', where: '協力歯科医院', amount: '受診券で無料（1回）',
    note: '母子健康手帳と一緒にもらう受診券を使います。体調の安定する妊娠中期がおすすめです。' },
  { id: 'hospital', group: 'pregnancy', title: '分娩施設の予約', where: '病院・産院',
    note: '人気の施設は早めに埋まります。クレジットカードで払えるか、上限額も確認しておきましょう。', legacy: '分娩施設の予約' },
  { id: 'direct-pay', group: 'pregnancy', title: '直接支払制度を「利用しない」と産院に伝える', where: '産院',
    note: '出産費用をカードで全額払うため、合意書で「利用しない」を選びます。合意文書の写しは出産育児一時金の申請に使うので保管を。',
    legacy: '出産育児一時金（直接支払制度）の合意' },
  { id: 'card-limit', group: 'pregnancy', title: 'クレジットカードの利用枠を確認（必要なら一時増枠）', where: 'カード会社',
    when: { base: 'due', days: -30, kind: 'by' },
    note: '出産費用は50〜80万円ほどになることもあります。入院前に、利用枠と産院で使えるカードの種類を確認しましょう。' },
  { id: 'insurance-check', group: 'pregnancy', title: '民間の医療保険・共済の内容を確認', where: '保険会社',
    note: '帝王切開・吸引分娩・切迫早産の入院などは給付の対象になることがあります。請求に診断書が要るかも確認を。' },
  { id: 'helper', group: 'pregnancy', title: '産前産後ヘルパーの事前登録（必要なら）', where: '区役所こども家庭支援課', amount: '1回1,500円',
    when: { base: 'due', days: -56, kind: 'from' },
    note: '日中に家事・育児を手伝う人がいない場合に使えます。産後分は妊娠32週から登録できます。開始の7日前までに窓口で申請。',
    url: `${Y}/ninshin/sanzensango.html` },
  { id: 'class', group: 'pregnancy', title: '両親教室・母親教室の申し込み', where: '区役所・産院',
    note: '沐浴や抱っこの練習、区の支援の紹介があります。パパも参加できます。' },

  // ---- ママの勤務先（産休・育休） ----
  { id: 'leave-report', plan: 'leave', group: 'retire', title: '勤務先に妊娠を報告し、産休・育休の予定を伝える', where: '勤務先',
    note: '通院の時間の確保や時差通勤などの「母性健康管理措置」を使えます。医師の指導は「母健連絡カード」で勤務先に伝えられます。',
    legacy: '勤務先への妊娠の報告' },
  { id: 'maternity-leave', plan: 'leave', group: 'retire', title: '産前休業の申し出（予定日の6週間前から休めます）', where: '勤務先',
    when: { base: 'due', days: -42, kind: 'by' },
    note: '産前休業は予定日の6週間前（多胎は14週間前）から、本人が申し出れば取れます。産後8週間は働けません（6週を過ぎて医師が認めれば復帰も可）。最終出勤日と引き継ぎを早めに相談しましょう。',
    legacy: '産前休業の申請' },
  { id: 'leave-premium', plan: 'leave', group: 'retire', title: '産休・育休中の社会保険料の免除', where: '勤務先（年金事務所・健保へ申し出）',
    amount: '健康保険・厚生年金の保険料が免除',
    note: '手続きは通常、勤務先が行います。免除された期間も保険料を納めたものとして扱われ、将来の年金は減りません。' },
  { id: 'mom-childcare-leave', plan: 'leave', group: 'retire', title: 'ママの育児休業の申し出（とる場合）', where: '勤務先',
    when: { base: 'birth', days: 27, kind: 'by' }, deadline: '育休開始（産後57日目）の1か月前まで',
    note: '産後休業が終わった翌日から育休に入るのが一般的です。終わりの日（子どもの1歳の誕生日の前日まで。保育園に入れないときは最長2歳まで延長）も伝えます。' },
  { id: 'mom-childcare-benefit', plan: 'leave', group: 'retire', title: 'ママの育児休業給付金・出生後休業支援給付金（育休をとる場合）', where: '勤務先を通じてハローワーク',
    amount: '休業前の賃金の67%（181日目から50%）',
    note: '手続きは通常、勤務先が行います（2か月ごとに支給）。パパも生後8週以内に14日以上育休をとると、ママにも最大28日分、13%が上乗せされます（ママは出生後16週以内の育休が対象）。' },
  { id: 'leave-resident-tax', plan: 'leave', group: 'retire', title: '育休中の住民税の払い方を確認', where: '勤務先・区役所',
    note: '住民税は前の年の収入にかかるため、育休中も請求があります。給与から引けない間は、納付書で払う（普通徴収）か、復帰後にまとめて引くかを勤務先に確認しましょう。' },

  // ---- ママの退職の前後 ----
  { id: 'tell-work', plan: 'retire', group: 'retire', title: '勤務先に妊娠と退職日を伝え、最終出勤日を相談', where: '勤務先',
    note: '退職日を予定日の42日前以降にして、その日を休み（有給など）にすると、退職後も出産手当金を受けられる場合があります。',
    legacy: '勤務先への妊娠の報告' },
  { id: 'sickpay-check', plan: 'retire', group: 'retire', title: '退職後も出産手当金を受けられるか確認', where: '勤務先の健康保険（健保組合・協会けんぽ）',
    check: 'sickpay', when: { base: 'retire', days: 0, kind: 'by' },
    note: '条件: 退職日まで健康保険に続けて1年以上加入／退職日が産前42日（多胎は98日）の期間に入っている／退職日に出勤していない。国民健康保険には出産手当金はありません。' },
  { id: 'lump-choice', plan: 'retire', group: 'retire', title: '出産育児一時金をどちらの保険から受けるか決める', where: '元の勤務先の健保 または パパの健保',
    check: 'lumpsum',
    note: '退職まで1年以上加入していて、退職後6か月以内の出産なら、元の健保から受けられます（付加給付がある健保組合も）。パパの扶養に入っていればパパの健保の「家族出産育児一時金」も選べます。受け取れるのはどちらか一方です。' },
  { id: 'retire-docs', plan: 'retire', group: 'retire', title: '退職時の書類を受け取る', where: '勤務先',
    when: { base: 'retire', days: 14, kind: 'by' },
    note: '離職票（失業給付の延長に必要）、源泉徴収票、健康保険の資格喪失証明書、基礎年金番号が分かるもの。' },
  { id: 'health-ins', plan: 'retire', group: 'retire', title: '退職後の健康保険の手続き', where: 'パパの勤務先（扶養）／区役所保険年金課（国保）／元の健保（任意継続）',
    when: { base: 'retire', days: 14, kind: 'by' },
    note: 'パパの扶養: 年収の見込みが130万円未満（失業給付を日額3,612円以上で受け取る間は外れます）。国保は14日以内、任意継続は退職翌日から20日以内に申請。' },
  { id: 'pension', plan: 'retire', group: 'retire', title: '国民年金の切り替え', where: 'パパの勤務先（第3号）／区役所保険年金課（第1号）',
    when: { base: 'retire', days: 14, kind: 'by' },
    note: 'パパの扶養なら第3号被保険者（保険料の負担なし）。扶養に入らない場合は第1号で、自分で保険料を納めます。' },
  { id: 'exempt', plan: 'retire', group: 'retire', title: '国民年金・国保の産前産後の保険料免除（第1号・国保の場合）', where: '区役所保険年金課',
    when: { base: 'due', days: -183, kind: 'from' },
    note: '出産予定月の前月から4か月分（多胎は3か月前から6か月分）の保険料が免除になります。予定日の6か月前から届け出できます。パパの扶養に入る場合は不要。' },
  { id: 'unemployment', plan: 'retire', group: 'retire', title: '失業給付（基本手当）の受給期間の延長申請', where: 'ハローワーク（郵送・代理も可）',
    when: { base: 'retire', days: 31, kind: 'from' },
    note: '妊娠・出産・育児ですぐ働けない間は、受給期間を最長4年まで延ばせます。退職の翌日から30日を過ぎたら申請できます。離職票・母子健康手帳などが必要。' },
  { id: 'resident-tax', plan: 'retire', group: 'retire', title: '住民税の支払い方法を確認', where: '勤務先・区役所',
    note: '1〜4月の退職は、5月分までの残りを最後の給与からまとめて差し引くのが原則です。6月からの新年度分は納付書で払います。' },

  // ---- 出産費用（カード払い）と還付・助成金 ----
  { id: 'pay-card', group: 'payment', title: '退院時に出産費用をクレジットカードで全額支払う', where: '産院',
    when: { base: 'birth', days: 7, kind: 'by' },
    note: '「領収・明細書」（出産費用の内訳が分かるもの）を必ず受け取り、保管します。' },
  { id: 'lump-sum', group: 'payment', title: '出産育児一時金の申請（産後に自分で申請）', where: '加入している健康保険（国保なら区役所保険年金課）',
    amount: '50万円（産科医療補償制度の対象外は48.8万円）', when: { base: 'birth', days: 730, kind: 'by' },
    deadline: '出産の翌日から2年以内',
    note: '直接支払制度を使わないので自分で申請します。申請書、領収・明細書の写し、直接支払制度を利用しない旨の合意文書の写し、出生を証明する書類（母子健康手帳など）、口座。振込は1〜2か月後。' },
  { id: 'lump-extra', group: 'payment', title: '健保組合の付加給付（出産育児一時金の上乗せ）を確認・申請', where: '加入している健保組合',
    note: '組合によって数万円の上乗せがあります。自動で出るか申請が必要か確認を。付加給付がある場合、横浜市の出産費用助成金はその分減ります。' },
  { id: 'yokohama-birth', group: 'payment', title: '横浜市 出産費用助成金', where: 'パマトコ（区役所では受け付けていません）', amount: '最大9万円',
    when: { base: 'birth', days: 365, kind: 'by' }, deadline: '出産の翌日から1年以内',
    note: '出産したママ本人が申請します。出産日から申請時まで横浜市に住民登録があること。母子健康手帳の表紙、加入している健康保険が分かる書類、本人名義の口座が分かるもの。付加給付があればその分を差し引いて支給。コールセンター 0120-547-059。',
    url: `${Y}/teate/syussanjosei.html` },
  { id: 'support2', group: 'payment', title: '妊婦のための支援給付（2回目）', where: 'パマトコ（出産したママが申請）', amount: '子ども1人につき5万円',
    when: { base: 'due', days: -56, kind: 'from' }, deadline: '予定日の8週間前から2年以内',
    note: 'こんにちは赤ちゃん訪問のときにも案内されます。母子健康手帳の番号が必要。振込は申請から約3か月後。',
    url: `${Y}/teate/syussankosodateouen.html` },
  { id: 'high-cost', group: 'payment', title: '高額療養費の申請（帝王切開など保険診療があった場合）', where: '加入している健康保険',
    deadline: '診療月の翌月1日から2年以内',
    note: 'マイナ保険証を使えば窓口の支払いが限度額までになります。カードで全額払った場合も、限度額を超えた分は後から戻ります。' },
  { id: 'private-claim', group: 'payment', title: '民間の医療保険・共済の請求（対象になる場合）', where: '保険会社',
    note: '帝王切開・吸引分娩・切迫早産の入院などが対象になることがあります。' },
  { id: 'sickpay', group: 'payment', title: '出産手当金の申請（受けられる場合）', where: '退職前に加入していた健康保険',
    amount: '休んだ日数×日額の約3分の2', when: { base: 'birth', days: 57, kind: 'from' },
    deadline: '休んだ日ごとに翌日から2年以内',
    note: '産前42日〜産後56日のうち働かなかった日が対象。産後56日を過ぎてからまとめて申請するのが一般的です。医師・助産師の証明が必要。',
    legacy: '出産手当金の申請',
    variants: { leave: {
      title: '出産手当金の申請', where: '勤務先の健康保険（多くは勤務先を通じて申請）',
      note: '産前42日（多胎は98日）〜産後56日の休んだ日が対象です。給与が出ない日に支給されます（給与が少ない日は差額）。産後56日を過ぎてからまとめて申請するのが一般的で、医師・助産師の証明と勤務先の証明が必要。',
    } } },

  // ---- 生まれてすぐ ----
  { id: 'birth-reg', group: 'birth', title: '出生届', where: '区役所戸籍課',
    when: { base: 'birth', days: 13, kind: 'by' }, deadline: '生まれた日を含めて14日以内',
    note: '産院で書いてもらう出生証明書と一緒に出します。名前の読み仮名も書きます。', legacy: '出生届' },
  { id: 'child-allowance', group: 'birth', title: '児童手当の申請（認定請求）', where: '区役所こども家庭支援課／パマトコ',
    amount: '3歳未満は月1万5千円（第3子以降は月3万円）', when: { base: 'birth', days: 15, kind: 'by' },
    deadline: '出生日の翌日から15日以内',
    note: '所得の高いほうの親（多くはパパ）が申請します。遅れると遅れた月の分は受け取れません。所得制限はありません。', legacy: '児童手当の申請' },
  { id: 'baby-ins', group: 'birth', title: '赤ちゃんの健康保険への加入', where: 'パパの勤務先（扶養）',
    when: { base: 'birth', days: 27, kind: 'by' },
    note: '1か月健診までに資格確認書（またはマイナ保険証）があると安心です。', legacy: '赤ちゃんの健康保険への加入' },
  { id: 'child-medical', group: 'birth', title: '小児医療証の交付申請', where: 'パマトコ／区役所保険年金課',
    amount: '0歳〜18歳の年度末まで、保険診療の自己負担なし',
    note: '健康保険に加入したらすぐ申請します。医療証が届く前に払った分は、後から払い戻しを申請できます。',
    url: 'https://www.city.yokohama.lg.jp/kenko-iryo-fukushi/kenko-iryo/iryohijosei/shoni/child.html',
    legacy: '乳幼児医療費助成の申請' },
  { id: 'birth-notice', group: 'birth', title: '出生通知書を出す（赤ちゃん訪問の申し込み）', where: '区役所こども家庭支援課',
    note: '母子健康手帳についているはがき、または電子申請で。助産師・保健師の家庭訪問や、こんにちは赤ちゃん訪問の案内につながります。' },

  // ---- 産後〜1年 ----
  { id: 'postnatal-check', group: 'postpartum', title: '産婦健診（産後2週間・1か月）', where: '産院', amount: '1回5,000円の受診券×2回',
    when: { base: 'birth', days: 60, kind: 'by' },
    note: '協力医療機関で受診券を使います。払い戻しの制度はありません。' },
  { id: 'month1', group: 'postpartum', title: '1か月児健診', where: '産院・小児科', amount: '受診票で上限6,578円',
    when: { base: 'birth', days: 41, kind: 'by' }, deadline: '生後27〜41日に受診',
    note: '妊娠8か月ごろに届く受診票と、受診券つづりの「1回目の医療機関健診」の券を持っていきます。市外で受けたら1年以内に払い戻し申請。',
    url: `${Y}/shido/kenshin/kennkousinnsa.html` },
  { id: 'hearing', group: 'postpartum', title: '新生児聴覚検査の補助', where: '産院', amount: '上限3,000円（AABR）／1,500円（OAE）',
    note: '入院中の検査で補助券を出します。補助券が使えなかった場合は、出産日から1年以内に払い戻し申請。',
    url: `${Y}/shido/kenshin/chokakukensa-jigyou.html` },
  { id: 'checkup-refund', group: 'postpartum', title: '妊婦健診の補助券が使えなかった分の払い戻し（該当する場合）', where: '区役所こども家庭支援課',
    when: { base: 'birth', days: 364, kind: 'by' }, deadline: '最後の健診か出産日から1年以内',
    url: `${Y}/shido/kenshin/ninpukenshin.html` },
  { id: 'visit', group: 'postpartum', title: 'こんにちは赤ちゃん訪問', where: '区役所こども家庭支援課',
    when: { base: 'birth', days: 120, kind: 'by' },
    note: '生後4か月までに訪問員が来ます。支援給付（2回目）の案内もあります。' },
  { id: 'aftercare', group: 'postpartum', title: '産後母子ケア（宿泊・日帰り・訪問）の利用（必要なら）', where: '区役所こども家庭支援課',
    note: '体調や育児に不安があるとき、助産所などで休みながら授乳・育児の相談ができます。' },
  { id: 'nursery', plan: 'leave', group: 'postpartum', title: '保育園の入園申し込み', where: '区役所こども家庭支援課（原則オンライン申請）',
    deadline: '4月入所の一次申請は前の年の秋',
    note: '復職したい時期から逆算して申し込みます。4月入所は前の年の秋に一次申請、年が明けて二次申請があります。見学は早めに。入れなかったときの「保留通知」は育休の延長に使います。',
    url: 'https://www.city.yokohama.lg.jp/kosodate-kyoiku/hoiku-yoji/shisetsu/riyou/hoikuriyou/' },
  { id: 'return-work', plan: 'leave', group: 'postpartum', title: '復職の準備（復帰日・時短勤務・育休延長の確認）', where: '勤務先',
    note: '復帰日の相談、3歳までの短時間勤務、保育園に入れなかった場合の育休延長（申し出は延長の2週間前まで）を確認しましょう。' },
  { id: 'unemployment-start', plan: 'retire', group: 'postpartum', title: '働けるようになったら失業給付の受給手続き', where: 'ハローワーク',
    note: '延長した受給期間の中で、求職の申し込みをして受給します。受給中はパパの扶養の条件に注意。' },

  // ---- パパの勤務先 ----
  { id: 'papa-leave', group: 'papa', title: '産後パパ育休・育児休業の申し出', where: 'パパの勤務先',
    when: { base: 'due', days: -30, kind: 'by' },
    note: '産後パパ育休（生後8週以内に最大4週）は原則2週間前まで、育児休業は1か月前までに申し出ます。', legacy: '育児休業の申請' },
  { id: 'papa-benefit', group: 'papa', title: '育児休業給付金・出生後休業支援給付金', where: '勤務先を通じてハローワーク',
    amount: '休業前の賃金の67%＋13%',
    note: '生後8週以内に14日以上育休をとると、出生後休業支援給付金（13%）が上乗せされます。ママが働いていない場合はパパだけの育休でも対象です。手続きは通常、勤務先が行います。',
    legacy: '育児休業給付金の申請',
    variants: { leave: {
      note: '生後8週以内に14日以上育休をとり、ママも育休をとると、出生後休業支援給付金（13%、最大28日分）が上乗せされます（ママは産後休業中なので、ママの育休より先でも対象）。手続きは通常、勤務先が行います。',
    } } },
  { id: 'papa-dependents', group: 'papa', title: '扶養の追加（ママ・赤ちゃん）と家族手当・出産祝い金', where: 'パパの勤務先',
    note: '家族手当や、勤務先・健保組合・共済会の出産祝い金がないかも確認しましょう。' },
  { id: 'papa-yearend', group: 'papa', title: '年末調整で配偶者控除・扶養を申告', where: 'パパの勤務先',
    note: 'ママが退職した年の所得が少なければ、パパの配偶者控除（配偶者特別控除）を受けられます。',
    variants: { leave: {
      note: '出産手当金・育児休業給付金は非課税なので、ママの給与収入が少ない年は、パパが配偶者控除（配偶者特別控除）を受けられることがあります。',
    } } },

  // ---- 税金 ----
  { id: 'receipts', group: 'tax', title: '医療費の領収書・通院の交通費をまとめておく', where: '自宅',
    note: '妊婦健診の自己負担、出産費用、通院の電車・バス代、陣痛時のタクシー代も医療費控除の対象です（里帰りの交通費などは対象外）。' },
  { id: 'medical-deduction', group: 'tax', title: '医療費控除（確定申告）', where: '税務署・e-Tax',
    deadline: '出産した年の翌年3月15日まで（還付申告は5年以内）',
    note: '家族の医療費から、出産育児一時金・保険金などで補てんされた額を引き、10万円（所得200万円未満は所得の5%）を超えた分が控除されます。所得の高い人がまとめて申告すると有利。横浜市の出産費用助成金の扱いは税務署で確認を。',
    legacy: '医療費控除（該当する場合）' },
  { id: 'mama-tax', plan: 'retire', group: 'tax', title: 'ママの退職した年の確定申告（還付）', where: '税務署・e-Tax',
    deadline: '翌年1月から5年以内',
    note: '年の途中で退職して再就職しないと年末調整がないため、確定申告で源泉徴収された所得税が戻ることがあります。源泉徴収票が必要。' },
];

const tplById = new Map(PROC_TEMPLATE.map((t) => [t.id, t]));
// 働き方に合わせた内容のひな形
export function procTemplate(id, plan = 'leave') {
  const t = tplById.get(id);
  return t && t.variants?.[plan] ? { ...t, ...t.variants[plan] } : t;
}
export const inPlan = (t, plan) => !t.plan || t.plan === plan;

// 編集できる項目
export const PROC_FIELDS = ['title', 'group', 'where', 'amount', 'deadline', 'note', 'url', 'date'];

export const taskRecordId = (childId, tplId) => `pt.${childId}.${tplId}`;

// 計算の基準日。生まれる前の「生まれた日」は予定日で代用する（estimated）
export function baseDate(child, base) {
  if (!child) return null;
  if (base === 'due') return { date: parseDate(child.dueDate), estimated: false };
  if (base === 'birth') {
    const b = parseDate(child.birthDate);
    if (b) return { date: b, estimated: false };
    return { date: parseDate(child.dueDate), estimated: true };
  }
  if (base === 'retire') return { date: parseDate(child.retireDate), estimated: false };
  return null;
}

/**
 * ひな形と記録を合わせた一覧を作る。
 * records: その子どもの task 記録、checks: 以前の手続きリストのチェック（proc:項目名）
 */
export function buildTasks(child, records = [], checks = {}) {
  const byTpl = new Map();
  const custom = [];
  for (const r of records) {
    if (r.tplId && tplById.has(r.tplId)) byTpl.set(r.tplId, r);
    else if (r.custom) custom.push(r);
  }
  const plan = planOf(child);
  const out = [];
  for (const base of PROC_TEMPLATE) {
    if (!inPlan(base, plan)) continue;
    const t = procTemplate(base.id, plan);
    const r = byTpl.get(t.id);
    const edited = !!r && PROC_FIELDS.some((f) => r[f] != null && r[f] !== (t[f] ?? ''));
    const item = {
      id: r?.id || taskRecordId(child.id, t.id),
      tplId: t.id,
      custom: false,
      edited,
      hidden: !!r?.hidden,
      done: r?.done != null ? !!r.done : !!(t.legacy && checks[`proc:${t.legacy}`]),
      doneDate: r?.doneDate || '',
      when: t.when || null,
      check: t.check || null,
      order: PROC_TEMPLATE.indexOf(base),
    };
    for (const f of PROC_FIELDS) item[f] = r?.[f] != null ? r[f] : (t[f] ?? '');
    out.push(item);
  }
  custom.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  custom.forEach((r, i) => {
    const item = { id: r.id, tplId: null, custom: true, edited: false, hidden: !!r.hidden, done: !!r.done, doneDate: r.doneDate || '', when: null, check: null, order: PROC_TEMPLATE.length + i };
    for (const f of PROC_FIELDS) item[f] = r[f] ?? '';
    if (!PROC_GROUPS.some((g) => g.id === item.group)) item.group = 'other';
    out.push(item);
  });
  for (const item of out) Object.assign(item, taskDue(item, child));
  return out;
}

// 期限の目安（自分で決めた日付が優先）
export function taskDue(item, child) {
  const own = parseDate(item.date);
  if (own) return { due: own, dueKind: 'by', dueEstimated: false, dueBase: null };
  if (!item.when) return { due: null, dueKind: null, dueEstimated: false, dueBase: null };
  const b = baseDate(child, item.when.base);
  if (!b?.date) return { due: null, dueKind: item.when.kind, dueEstimated: false, dueBase: item.when.base };
  return { due: addDays(b.date, item.when.days), dueKind: item.when.kind, dueEstimated: b.estimated, dueBase: item.when.base };
}

// 'done' | 'overdue' | 'soon'（14日以内）| 'open'（申請できる期間に入った）| 'later' | 'none'
export function taskStatus(item, on) {
  if (item.done) return 'done';
  if (!item.due) return 'none';
  const d = diffDays(item.due, on);
  if (item.dueKind === 'from') return d <= 0 ? 'open' : d <= 14 ? 'soon' : 'later';
  if (d < 0) return 'overdue';
  return d <= 14 ? 'soon' : 'later';
}

export function procProgress(tasks) {
  const visible = tasks.filter((t) => !t.hidden);
  return { done: visible.filter((t) => t.done).length, total: visible.length };
}

// 期限の近い順（完了・非表示・期限なしは除く）
export function upcomingTasks(tasks, on, limit = 3) {
  return tasks
    .filter((t) => !t.hidden && !t.done && t.due && !(t.dueKind === 'from' && diffDays(t.due, on) <= 0))
    .sort((a, b) => a.due - b.due || a.order - b.order)
    .slice(0, limit);
}

export function sortByDue(tasks) {
  return [...tasks].sort((a, b) => {
    if (!!a.due !== !!b.due) return a.due ? -1 : 1;
    return (a.due && b.due ? a.due - b.due : 0) || a.order - b.order;
  });
}

/**
 * 退職日と予定日から分かること（制度の条件の目安）。
 * sickpay: 退職日が産前42日の期間（予定日の41日前〜）に入っているか
 * lumpsum: 退職後6か月以内の出産か（元の健保から一時金を受けられる期間）
 */
export function retireChecks(child) {
  const retire = parseDate(child?.retireDate);
  const due = parseDate(child?.dueDate);
  const birth = parseDate(child?.birthDate) || due;
  const out = {};
  if (retire && due) {
    const from = addDays(due, -41);
    out.sickpay = {
      ok: diffDays(retire, from) >= 0,
      from: formatDate(from),
    };
  }
  if (retire && birth) {
    const limit = new Date(Date.UTC(retire.getUTCFullYear(), retire.getUTCMonth() + 6, retire.getUTCDate()));
    out.lumpsum = { ok: diffDays(birth, retire) > 0 && diffDays(limit, birth) >= 0, until: formatDate(limit) };
  }
  return out;
}
