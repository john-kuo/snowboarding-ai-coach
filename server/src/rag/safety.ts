import type { Lang } from "./types.js";

/** Tags carried by the safety cards in knowledge/ (front-matter `tags:`). */
export type SafetyTag = "safety:injury" | "safety:offpiste";

const RULES: Record<SafetyTag, Record<Lang, RegExp>> = {
  "safety:injury": {
    en: /\b(head|helmet|concuss\w*|dizz\w*|nause\w*|knocked out|blacked out|pass(?:ed)? out|hurt|pain\w*|injur\w*|broke\w*|fractur\w*|sprain\w*|swell\w*|numb\w*|bleed\w*|crash\w*|wrist|knee|neck|ankle)\b/i,
    ja: /頭|ヘルメット|脳震盪|めまい|吐き気|痛|怪我|ケガ|骨折|捻挫|腫|しびれ|出血|転倒|手首|膝|首|足首|ぼーっと|ぼんやり/,
    zh: /头|头盔|脑震荡|晕|恶心|痛|疼|受伤|骨折|扭|肿|麻|出血|手腕|膝|脖子|脚踝/,
  },
  "safety:offpiste": {
    en: /\b(off[- ]?piste|back ?country|side ?country|out of bounds|closed|closure|rope[sd]?|gate|avalanche|slide path|cornice|untracked|powder stash|boundary|ski patrol|ducking)\b/i,
    ja: /コース外|バックカントリー|サイドカントリー|閉鎖|立入禁止|立ち入り禁止|ロープ|ゲート|雪崩|新雪|パウダー|管理区域外/,
    zh: /雪道外|野雪|封闭|禁区|绳|雪崩|出界|粉雪|新雪|边界|越界/,
  },
};

/** Safety-first rule: which safety card families a question must always pull in. Pure, no I/O. */
export function safetyTags(question: string, lang: Lang): SafetyTag[] {
  const tags: SafetyTag[] = [];
  for (const [tag, byLang] of Object.entries(RULES) as [SafetyTag, Record<Lang, RegExp>][]) {
    // check the selected language and English, since riders mix languages (e.g. "off-piste" in a JA sentence)
    if (byLang[lang].test(question) || byLang.en.test(question)) tags.push(tag);
  }
  return tags;
}

/** Merge forced safety sources on top of ranked ones: safety first, no duplicates, capped at k. */
export function withSafetyFirst<T extends { chunkId: number }>(safety: T[], ranked: T[], k: number): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const s of [...safety, ...ranked]) {
    if (seen.has(s.chunkId)) continue;
    seen.add(s.chunkId);
    out.push(s);
  }
  // never drop a safety source to make room: cap only trims the ranked tail
  return out.slice(0, Math.max(k, safety.length));
}
