import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makePool } from "../server/src/rag/db.ts";
import { makeEmbedder } from "../server/src/rag/embedder.ts";
import { createRetriever, type Mode } from "../server/src/rag/retrieve.ts";
import type { Lang } from "../server/src/rag/types.ts";

/** Retrieval eval: no LLM, no API cost. Needs Postgres up and `npm run ingest` done. */
interface Q { id: string; lang: Lang; query: string; expected: string[] }
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const qs: Q[] = JSON.parse(readFileSync(here("./retrieval-cases.json"), "utf8"));
const K = 5;

const pool = makePool();
const embedder = makeEmbedder();
const systems: { name: string; mode: Mode; safety: boolean }[] = [
  { name: "vector only", mode: "vector", safety: false },
  { name: "full-text only", mode: "fts", safety: false },
  { name: "hybrid (RRF)", mode: "hybrid", safety: false },
  { name: "hybrid + safety-first rule", mode: "hybrid", safety: true },
];

interface Score { recall: number; rr: number; hit: number }
function score(slugs: string[], expected: string[]): Score {
  const top = [...new Set(slugs)].slice(0, K); // chunk -> document, de-duplicated, order kept
  const found = expected.filter((e) => top.includes(e)).length;
  const first = top.findIndex((s) => expected.includes(s));
  return { recall: found / expected.length, rr: first < 0 ? 0 : 1 / (first + 1), hit: found > 0 ? 1 : 0 };
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const fmt = (x: number) => x.toFixed(3);

const table: Record<string, Record<string, Score[]>> = {};
const misses: string[] = [];
for (const s of systems) {
  const r = createRetriever(pool, embedder, s.mode, { safety: s.safety });
  table[s.name] = { all: [], en: [], ja: [], zh: [] };
  for (const q of qs) {
    // retrieve more than K chunks so de-duplication to documents can still fill K slots
    const res = await r.retrieve(q.query, { lang: q.lang, level: "unknown", k: K * 2 });
    const sc = score(res.map((x) => x.slug), q.expected);
    table[s.name].all.push(sc);
    table[s.name][q.lang].push(sc);
    if (s.name === "hybrid (RRF)" && sc.hit === 0)
      misses.push(`- ${q.id} [${q.lang}] "${q.query}" expected ${q.expected.join(" | ")}, got ${[...new Set(res.map((x) => x.slug))].slice(0, K).join(", ")}`);
  }
}

let md = `# Retrieval eval\n\n- Date: ${new Date().toISOString()}\n- Embedder: \`${embedder.name}\`\n- Queries: ${qs.length} (${qs.filter((q) => q.lang === "en").length} EN / ${qs.filter((q) => q.lang === "ja").length} JA / ${qs.filter((q) => q.lang === "zh").length} ZH), K = ${K}\n- recall@${K} = fraction of the expected documents found in the top ${K} documents (averaged); MRR = mean reciprocal rank of the first expected document.\n\n`;
md += `| Retriever | recall@${K} | MRR | recall@${K} EN | recall@${K} JA | recall@${K} ZH |\n|---|---|---|---|---|---|\n`;
for (const s of systems) {
  const t = table[s.name];
  md += `| ${s.name} | ${fmt(avg(t.all.map((x) => x.recall)))} | ${fmt(avg(t.all.map((x) => x.rr)))} | ${fmt(avg(t.en.map((x) => x.recall)))} | ${fmt(avg(t.ja.map((x) => x.recall)))} | ${fmt(avg(t.zh.map((x) => x.recall)))} |\n`;
}
md += `\n"hybrid + safety-first rule" adds the forced safety cards on top of the hybrid ranking; the other three rows measure the rankers alone.\n`;
if (misses.length) md += `\n## Hybrid misses (no expected document in top ${K})\n\n${misses.join("\n")}\n`;
writeFileSync(here("./reports/retrieval.md"), md);
console.log(md);
await pool.end();
