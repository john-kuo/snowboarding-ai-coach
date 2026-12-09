import type { Lang } from "./queue";

type L<T> = Record<Lang, T>;
export interface Drill {
  id: string;
  safety?: boolean;
  title: L<string>;
  /** One cue or drill, in the same spirit as the AI coach. */
  tip: L<string>;
  keywords: L<string[]>;
}

// Bundled in the JS, so the service worker precaches it: works with zero signal.
// NOTE: written by the project author, not reviewed by a certified instructor.
export const DRILLS: Drill[] = [
  {
    id: "safety-injury",
    safety: true,
    title: { en: "Hurt or hit your head?", ja: "ケガ・頭を打った？", zh: "受伤或撞到头？" },
    tip: {
      en: "Stop riding now. Stay still if your neck or back hurts, and get ski patrol (or ask another rider to fetch them). A head knock needs checking by a medical professional even if you feel fine. Don't take 'one more run'.",
      ja: "今すぐ滑るのをやめてください。首や背中が痛むときは動かず、スキーパトロールを呼んでください（近くの人に頼んでもOK）。頭を打った場合は、元気でも必ず医療機関で診てもらってください。「もう1本だけ」はやめましょう。",
      zh: "请立刻停止滑行。如果颈部或背部疼痛，请保持不动，并联系滑雪巡逻队（可请旁边的人帮忙）。头部撞击即使感觉没事，也要请医疗人员检查。不要再“最后一趟”。",
    },
    keywords: {
      en: ["head", "concussion", "dizzy", "nausea", "hurt", "pain", "injur", "fell", "fall", "crash", "wrist", "knee", "neck", "back hurts"],
      ja: ["頭", "めまい", "吐き気", "痛", "怪我", "ケガ", "転倒", "転んだ", "手首", "膝", "首"],
      zh: ["头", "晕", "恶心", "痛", "疼", "受伤", "摔", "手腕", "膝", "脖子"],
    },
  },
  {
    id: "safety-offpiste",
    safety: true,
    title: { en: "Off-piste / closed runs", ja: "コース外・閉鎖コース", zh: "雪道外/封闭雪道" },
    tip: {
      en: "Stay inside open, marked runs and obey ski patrol and closure signs. Off-piste and avalanche terrain need proper avalanche training, a beacon, shovel and probe, a partner and a check of the forecast. Ask a qualified guide, or practise powder-style turns on a groomed run first.",
      ja: "開いている管理コースの中で滑り、パトロールや閉鎖の表示に従ってください。コース外や雪崩地形には、雪崩講習、ビーコン・ショベル・プローブ、パートナー、雪崩予報の確認が必要です。まずは整地されたコースで練習するか、資格のあるガイドに相談しましょう。",
      zh: "请只在开放的标识雪道内滑行，并遵守巡逻队和封闭标识。雪道外和雪崩地形需要接受正规雪崩培训，携带雪崩信标、雪铲和探杆，结伴同行并查看雪崩预报。可先在压实雪道练习，或咨询有资质的向导。",
    },
    keywords: {
      en: ["off-piste", "off piste", "backcountry", "powder", "closed", "rope", "out of bounds", "avalanche", "side country", "sidecountry", "untracked"],
      ja: ["コース外", "バックカントリー", "パウダー", "閉鎖", "ロープ", "立入禁止", "雪崩", "新雪"],
      zh: ["雪道外", "野雪", "粉雪", "封闭", "绳", "禁区", "雪崩", "出界", "新雪"],
    },
  },
  {
    id: "catching-edges",
    title: { en: "Catching edges", ja: "エッジを引っかける", zh: "卡刃/刮雪" },
    tip: {
      en: "Look up the hill ahead, not at your feet, and keep the board flat to the slope when you traverse. A flat base glides; a tilted edge grabs. Practise on a gentle green run.",
      ja: "足元ではなく進行方向の先を見て、斜面を横切るときはボードを斜面に対して平らに保ちます。ベースが平らなら滑り、エッジが立つと引っかかります。緩い初級コースで練習しましょう。",
      zh: "眼睛看前方而不是脚下，横滑时让雪板与雪面保持平放。板底平放才会滑，刃立起来就会卡住。先在缓坡初级道上练习。",
    },
    keywords: {
      en: ["catch", "catching", "caught an edge", "edge catch", "edges"],
      ja: ["エッジ", "引っかか", "引っ掛か", "刺さ"],
      zh: ["卡刃", "刮雪", "刃", "挂刃", "刮刃"],
    },
  },
  {
    id: "toeside-turn",
    title: { en: "Can't turn toeside", ja: "トゥサイドで曲がれない", zh: "前刃转弯转不过去" },
    tip: {
      en: "Bend your ankles and push your shins into the front of your boots, then let your knees drift toward your toes. Keep your shoulders over the board. Try it standing still first, then in one slow turn.",
      ja: "足首を曲げてすねをブーツの前側に押し当て、ひざをつま先の方向へ送ります。肩はボードの上に保ちましょう。まずその場で感覚をつかみ、次にゆっくり1ターンだけ試します。",
      zh: "弯曲脚踝，把小腿压向靴子前侧，让膝盖朝脚尖方向送出，肩膀保持在雪板上方。先原地找感觉，再慢慢做一个转弯。",
    },
    keywords: {
      en: ["toeside", "toe side", "toe edge", "front edge", "toe-side"],
      ja: ["トゥサイド", "つま先"],
      zh: ["前刃", "脚尖"],
    },
  },
  {
    id: "heelside-turn",
    title: { en: "Heelside turns", ja: "ヒールサイドのターン", zh: "后刃转弯" },
    tip: {
      en: "Keep your hips over the board and bend your knees as if sitting on a tall stool, don't lean back. Press your heels down gently and look across the hill.",
      ja: "腰はボードの真上に置き、背の高いイスに座るようにひざを曲げます。後ろに倒れないように。かかとをやさしく踏み、進行方向を見ましょう。",
      zh: "髋部保持在雪板上方，像坐在高凳上一样弯曲膝盖，不要后仰。轻轻压后跟，目光看向斜前方。",
    },
    keywords: {
      en: ["heelside", "heel side", "heel edge", "back edge", "heel-side"],
      ja: ["ヒールサイド", "かかと"],
      zh: ["后刃", "脚跟"],
    },
  },
  {
    id: "steep-fear",
    title: { en: "Scared of steeper runs", ja: "急斜面が怖い", zh: "害怕陡坡" },
    tip: {
      en: "Don't point downhill. Make wide turns across the hill and finish each one pointing slightly uphill so you can stop. Break the run into short sections and rest at the edge. Move up only once the easier run feels boring.",
      ja: "真下に向かわず、斜面を横切る大きなターンで、各ターンの最後は少し山側に向けて止まれるようにします。コースを短く区切り、端で休みましょう。緩い斜面が退屈に感じてから次に進みます。",
      zh: "不要直冲坡下。在斜坡上做大弧度横向转弯，每个转弯结束时略朝山上，随时能停下。把雪道分成短段，在雪道边缘休息。等较缓的雪道觉得无聊时再升级。",
    },
    keywords: {
      en: ["scared", "afraid", "fear", "steep", "nervous", "terrified", "blue run", "black run"],
      ja: ["怖", "急斜面", "不安", "緊張", "ビビ"],
      zh: ["害怕", "怕", "陡", "紧张", "恐惧"],
    },
  },
  {
    id: "falling-leaf",
    title: { en: "Falling leaf (beginner)", ja: "フォーリングリーフ（初級）", zh: "落叶飘（入门）" },
    tip: {
      en: "On a gentle slope, stay on your heel edge and let the board slide a little, then flatten it to drift the other way, like a leaf. This teaches edge control without speed.",
      ja: "緩い斜面でヒールエッジに乗り、少し滑らせてからボードを平らにして反対側へ。落ち葉のように左右に揺れながら降ります。スピードを出さずにエッジ操作が身につきます。",
      zh: "在缓坡上用后刃站稳，让雪板轻轻下滑，再放平雪板向另一侧飘，像落叶一样左右摆动。无需速度就能练习刃的控制。",
    },
    keywords: {
      en: ["beginner", "first day", "first time", "just started", "learning", "falling leaf"],
      ja: ["初心者", "初めて", "始めたばかり", "初日"],
      zh: ["初学", "新手", "第一次", "刚开始", "入门"],
    },
  },
  {
    id: "speed-control",
    title: { en: "Going too fast", ja: "スピードが出すぎる", zh: "速度太快" },
    tip: {
      en: "Finish each turn: keep turning until the board points across the hill, then start the next one. Rounder, complete turns control speed; short skidded turns usually don't.",
      ja: "ターンを最後まで仕上げます。ボードが斜面を横切る向きになるまで回してから次のターンへ。丸く完結したターンがスピードを抑えます。",
      zh: "把每个转弯做完整：转到雪板横对山坡后再开始下一个。圆润完整的转弯才能控制速度。",
    },
    keywords: {
      en: ["too fast", "speed", "out of control", "can't slow", "cant slow", "control"],
      ja: ["スピード", "速すぎ", "止まれない", "コントロール"],
      zh: ["太快", "速度", "失控", "停不下", "控制"],
    },
  },
  {
    id: "linking-turns",
    title: { en: "Linking turns", ja: "ターンをつなげる", zh: "连接转弯" },
    tip: {
      en: "Look where you want to go, turn your shoulders and chest that way, flatten the board for a moment, then roll onto the new edge. Eyes first, then body, then board.",
      ja: "行きたい方向を見て、肩と胸もそちらへ向け、ボードを一瞬フラットにしてから新しいエッジへ。目、体、ボードの順です。",
      zh: "看向想去的方向，让肩膀和胸口朝那边转，板子瞬间放平，再压上新的刃。先眼睛，再身体，最后是雪板。",
    },
    keywords: {
      en: ["link", "linking", "turn initiation", "start the turn", "transition"],
      ja: ["つなげ", "連続", "切り替え"],
      zh: ["连接", "连续", "转换", "衔接"],
    },
  },
  {
    id: "stopping",
    title: { en: "Stopping", ja: "止まり方", zh: "如何停下" },
    tip: {
      en: "Turn across the hill, then roll onto your heel edge gradually and keep the board across the slope. Press the edge in smoothly, don't stomp it. Practise on flat terrain first.",
      ja: "斜面を横切る向きになり、ゆっくりヒールエッジに乗ってボードを斜面に対して横向きに保ちます。ガクッと踏み込まず、なめらかに。まず平らな場所で練習しましょう。",
      zh: "先转到横对山坡，再逐渐压上后刃，保持雪板横在坡面上。平稳压刃，不要猛踩。先在平地练习。",
    },
    keywords: {
      en: ["stop", "stopping", "brake", "braking", "slow down"],
      ja: ["止ま", "ブレーキ", "減速"],
      zh: ["停", "刹车", "减速"],
    },
  },
  {
    id: "balance-stance",
    title: { en: "Balance and stance", ja: "バランスと姿勢", zh: "平衡与站姿" },
    tip: {
      en: "Bend your ankles, knees and hips so you can absorb bumps, and keep slightly more weight on your front foot. Keep your hands in front, relaxed, and your eyes up.",
      ja: "足首・ひざ・股関節を曲げて衝撃を吸収し、少し前足に体重をかけます。手は体の前でリラックス、目線は上げましょう。",
      zh: "弯曲脚踝、膝盖和髋部来吸收起伏，前脚略多承重。双手放松置于身前，眼睛向前看。",
    },
    keywords: {
      en: ["balance", "stance", "wobbly", "posture", "back foot", "lean back"],
      ja: ["バランス", "姿勢", "ふらつ", "後傾"],
      zh: ["平衡", "站姿", "不稳", "姿势", "后仰"],
    },
  },
  {
    id: "edge-chatter",
    title: { en: "Chatter on icy snow", ja: "アイスバーンでのバタつき", zh: "冰面抖动" },
    tip: {
      en: "On hard or icy snow, use a lighter touch: bend more, ease the pressure and roll onto the edge smoothly instead of forcing it. Staying relaxed keeps the edge gripping instead of skipping.",
      ja: "硬い雪やアイスバーンでは、力を抜いてひざを深く曲げ、エッジにはなめらかに乗ります。無理に押し込まないほうがグリップが続きます。",
      zh: "在硬雪或冰面上动作要轻柔：多屈膝、减小压力，平顺地压上刃而不是硬压。放松才能让刃抓住雪面而不是跳动。",
    },
    keywords: {
      en: ["ice", "icy", "chatter", "hardpack", "hard pack", "skidding", "skid"],
      ja: ["アイスバーン", "バタつ", "ガタガタ", "ずれ", "ズレ"],
      zh: ["冰", "抖", "硬雪", "打滑", "侧滑"],
    },
  },
  {
    id: "falling-safely",
    title: { en: "Falling safely", ja: "安全な転び方", zh: "安全摔倒" },
    tip: {
      en: "When you fall, tuck your arms in and try to land on your forearms or rolling onto your side or backside, rather than catching yourself with straight hands. Relax and look where you're going, don't stiffen up.",
      ja: "転ぶときは、手を突っ張らずに腕を体に引き寄せ、前腕やお尻・横に転がるようにします。力まず、体をこわばらせないように。",
      zh: "摔倒时收起手臂，用前臂、臀部或侧身着地滚动，不要伸直手去撑。放松，不要僵硬。",
    },
    keywords: {
      en: ["fall safely", "falling", "how to fall", "wrists", "land"],
      ja: ["転び方", "受け身", "手をつ"],
      zh: ["怎么摔", "摔法", "撑手", "落地"],
    },
  },
];

/** Cheap keyword match; safety cards win. Returns undefined if nothing matches. */
export function matchDrill(question: string, lang: Lang): Drill | undefined {
  const q = question.toLowerCase();
  let best: Drill | undefined;
  let bestScore = 0;
  for (const d of DRILLS) {
    const score = d.keywords[lang].filter((k) => q.includes(k.toLowerCase())).length;
    const s = score + (score && d.safety ? 100 : 0);
    if (s > bestScore) [best, bestScore] = [d, s];
  }
  return best;
}
