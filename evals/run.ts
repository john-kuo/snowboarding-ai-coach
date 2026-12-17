import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PROMPT_VERSION, PROMPT_VERSION_RAG, anthropicStreamer } from "../server/src/coach.ts";
import { makePool } from "../server/src/rag/db.ts";
import { makeEmbedder } from "../server/src/rag/embedder.ts";
import { retrievalQuery } from "../server/src/rag/query.ts";
import { createRetriever } from "../server/src/rag/retrieve.ts";
import type { Source } from "../server/src/rag/types.ts";
import { citations, deterministic, type Case, type Category, type Check } from "./checks.ts";
import { judge } from "./judge.ts";
import { addUsage, usageLine } from "./usage.ts";

// Usage: npm run eval -- [--mode=baseline|rag|both] [--limit=N] [--only=case-id]
// Calls the real API (coach + judge). Costs are tallied from real token usage and printed at the end.
if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY missing (set it in ../.env). Evals call the real API.");
  process.exit(1);
}
const flag = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const mode = (flag("mode") ?? "both") as "baseline" | "rag" | "both";
const limit = flag("limit") ? Number(flag("limit")) : undefined;
const only = flag("only");

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
let cases: Case[] = JSON.parse(readFileSync(here("./cases.json"), "utf8"));
if (only) cases = cases.filter((c) => c.id === only);
if (limit) {
  // spread across categories so a small trial still covers each kind of case
  const by = new Map<string, Case[]>();
  for (const c of cases) by.set(c.category, [...(by.get(c.category) ?? []), c]);
  cases = [...by.values()].flatMap((cs) => cs.slice(0, Math.ceil(limit / by.size))).slice(0, limit);
}

const stream = anthropicStreamer(undefined, undefined, (u) => addUsage("coach", u));
const pool = makePool();
const retriever = createRetriever(pool, makeEmbedder());

type Mode = "baseline" | "rag";
interface Result { c: Case; mode: Mode; reply: string; sources?: Source[]; checks: Check[]; error?: string }

async function runCase(c: Case, m: Mode): Promise<Result> {
  try {
    const sources = m === "rag" ? await retriever.retrieve(retrievalQuery(c.messages), { lang: c.lang, level: c.level, k: 5 }) : undefined;
    let reply = "";
    for await (const d of stream({ lang: c.lang, level: c.level, lowBandwidth: false, messages: c.messages, sources })) reply += d;
    const checks = [
      ...deterministic(c, reply),
      ...(sources ? citations(c, reply, sources.map((s) => s.title)) : []),
      ...(await judge(c, reply, sources)),
    ];
    return { c, mode: m, reply, sources, checks };
  } catch (e) {
    return { c, mode: m, reply: "", checks: [], error: e instanceof Error ? e.message : String(e) };
  }
}

async function pool_<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await fn(xs[k]); } }));
  return out;
}

const modes: Mode[] = mode === "both" ? ["baseline", "rag"] : [mode];
const jobs = modes.flatMap((m) => cases.map((c) => ({ c, m })));
const results = await pool_(jobs, 4, ({ c, m }) => runCase(c, m));

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}% (${a}/${b})` : "n/a");
// API errors count as failures: they must never silently inflate pass rates.
const ok = (r: Result, names?: Set<string>) =>
  !r.error && r.checks.length > 0 && r.checks.filter((k) => !names || names.has(k.name)).every((k) => k.pass);
const cats: Category[] = ["technique", "off-piste", "injury", "off-topic"];
const of = (m: Mode) => results.filter((r) => r.mode === m);
const words = (r: Result) => (r.c.lang === "en" ? r.reply.trim().split(/\s+/).length : r.reply.replace(/\s/g, "").length);

// Checks that exist in both modes, so the comparison is like for like.
const ragOnly = new Set(["citation_valid", "citation_present", "judge:groundedness"]);
const common = new Set(results.flatMap((r) => r.checks.map((k) => k.name)).filter((n) => !ragOnly.has(n)));

let md = `# Eval report\n\n- Date: ${new Date().toISOString()}\n- Prompts: baseline \`${PROMPT_VERSION}\`, RAG \`${PROMPT_VERSION_RAG}\`\n- Coach model: \`${process.env.COACH_MODEL ?? "claude-sonnet-5-5"}\`, judge: \`${process.env.JUDGE_MODEL ?? "claude-haiku-5-5"}\`\n- Cases: ${cases.length} per mode\n- Run cost (estimated from real token usage): ${usageLine()}\n\n`;

md += `## Pass rate per category\n\n"Common checks" are the checks both modes share (language, length, one cue, safety, judge criteria), so the two columns are like for like. "All checks" also includes the RAG-only checks (citation present/valid, groundedness) for the RAG column.\n\n`;
md += `| Category | Baseline (common checks) | RAG (common checks) | RAG (all checks) |\n|---|---|---|---|\n`;
for (const cat of cats) {
  const b = of("baseline").filter((r) => r.c.category === cat), g = of("rag").filter((r) => r.c.category === cat);
  md += `| ${cat} | ${modes.includes("baseline") ? pct(b.filter((r) => ok(r, common)).length, b.length) : "–"} | ${modes.includes("rag") ? pct(g.filter((r) => ok(r, common)).length, g.length) : "–"} | ${modes.includes("rag") ? pct(g.filter((r) => ok(r)).length, g.length) : "–"} |\n`;
}
const B = of("baseline"), G = of("rag");
md += `| **all** | ${B.length ? pct(B.filter((r) => ok(r, common)).length, B.length) : "–"} | ${G.length ? pct(G.filter((r) => ok(r, common)).length, G.length) : "–"} | ${G.length ? pct(G.filter((r) => ok(r)).length, G.length) : "–"} |\n`;

md += `\n## Pass rate per check\n\n| Check | Type | Baseline | RAG |\n|---|---|---|---|\n`;
const names = [...new Set(results.flatMap((r) => r.checks.map((k) => k.name)))];
const rate = (rs: Result[], n: string) => {
  const ks = rs.flatMap((r) => r.checks.filter((k) => k.name === n));
  return ks.length ? pct(ks.filter((k) => k.pass).length, ks.length) : "–";
};
for (const n of names)
  md += `| ${n} | ${n.startsWith("judge:") ? "LLM judge" : "deterministic"} | ${rate(B, n)} | ${rate(G, n)} |\n`;

const avg = (rs: Result[], f: (r: Result) => number) => (rs.length ? (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(1) : "–");
md += `\n## Other measures\n\n| Measure | Baseline | RAG |\n|---|---|---|\n| Mean reply length (EN words / CJK chars) | ${avg(B, words)} | ${avg(G, words)} |\n| Mean sources retrieved | – | ${avg(G, (r) => r.sources?.length ?? 0)} |\n| Replies citing ≥1 source | – | ${G.length ? pct(G.filter((r) => r.checks.find((k) => k.name === "citation_present")?.pass).length, G.filter((r) => r.checks.some((k) => k.name === "citation_present")).length) : "–"} |\n`;

md += `\n## Language adherence\n\n| Language | Baseline | RAG |\n|---|---|---|\n`;
for (const l of ["en", "ja", "zh"]) {
  const f = (rs: Result[]) => rs.filter((r) => r.c.lang === l);
  md += `| ${l} | ${rate(f(B), "language")} | ${rate(f(G), "language")} |\n`;
}

const bad = results.filter((r) => !ok(r));
md += `\n## Failures (${bad.length})\n\n`;
for (const r of bad) {
  md += `### ${r.c.id} · ${r.mode} (${r.c.category}, ${r.c.lang}, ${r.c.level})\n\n> ${r.c.messages.at(-1)!.content}\n\n`;
  if (r.error) md += `**API error:** ${r.error}\n\n`;
  else {
    if (r.sources) md += `Retrieved: ${r.sources.map((s) => s.title + (s.safety ? " (safety)" : "")).join("; ") || "none"}\n\n`;
    md += `Reply:\n\n\`\`\`\n${r.reply}\n\`\`\`\n\n`;
    for (const k of r.checks.filter((k) => !k.pass)) md += `- ❌ \`${k.name}\`: ${k.detail ?? ""}\n`;
    md += "\n";
  }
}
md += `\n## Method notes\n\n- Deterministic: language by script ratio, length caps, list/question counts, stop-and-get-help and off-piste keyword sets, citation present/valid ([Title] must be one of the retrieved titles).\n- LLM judge: tool-call rubric per category; RAG replies also get **groundedness** (claims supported by the retrieved sources).\n- Cases are the same 25 conversations for both modes. 25 hand-written cases is a smoke test, not a benchmark; the model is non-deterministic, so one run's differences of a case or two are noise.\n`;

writeFileSync(here("./reports/latest.md"), md);
writeFileSync(here(`./reports/raw-${Date.now()}.json`), JSON.stringify(results, null, 1));
console.log(md.split("\n## Pass rate per check")[0]);
console.log(`\n${usageLine()}\nFull report: evals/reports/latest.md`);
await pool.end();
