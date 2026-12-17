import type { Lang } from "./types.js";

/**
 * Postgres has no built-in Japanese/Chinese word tokenizer. For ja/zh we index overlapping
 * character bigrams (plus single Latin words) with the 'simple' config; English uses the
 * 'english' config (stemming + stopwords). Same tokenizer is used for documents and queries.
 */
const CJK = /[぀-ヿ㐀-鿿]/;

export const ftsConfig = (lang: Lang) => (lang === "en" ? "english" : "simple");

/** Text to feed to to_tsvector(config, ...) at ingest time. */
export function indexText(text: string, lang: Lang): string {
  return lang === "en" ? text : cjkTerms(text).join(" ");
}

/** Terms for an OR query, already safe to put inside to_tsquery. */
export function queryTerms(text: string, lang: Lang): string[] {
  const raw = lang === "en" ? text.toLowerCase().match(/[a-z0-9]+/g) ?? [] : cjkTerms(text);
  return [...new Set(raw)].filter((t) => t.length > 1 || CJK.test(t)).slice(0, 40);
}

export function cjkTerms(text: string): string[] {
  const out: string[] = [];
  // split into runs of CJK characters vs Latin/number words
  for (const run of text.toLowerCase().match(/[぀-ヿ㐀-鿿]+|[a-z0-9]+/g) ?? []) {
    if (!CJK.test(run)) out.push(run);
    else if (run.length === 1) out.push(run);
    else for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}
