import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PROMPT_VERSION, anthropicStreamer } from "../server/src/coach.ts";
import { deterministic, type Case, type Category, type Check } from "./checks.ts";
import { judge } from "./judge.ts";

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY missing (set it in ../.env). Evals call the real API.");
  process.exit(1);
}

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const cases: Case[] = JSON.parse(readFileSync(here("./cases.json"), "utf8"));
const only = process.argv[2]; // optional: run a single case id
const stream = anthropicStreamer();

interface Result { c: Case; reply: string; checks: Check[]; error?: string }

async function runCase(c: Case): Promise<Result> {
  try {
    let reply = "";
    for await (const d of stream({ lang: c.lang, level: c.level, lowBandwidth: false, messages: c.messages })) reply += d;
    const checks = [...deterministic(c, reply), ...(await judge(c, reply))];
    return { c, reply, checks };
  } catch (e) {
    return { c, reply: "", checks: [], error: e instanceof Error ? e.message : String(e) };
  }
}

// small worker pool
async function pool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await fn(xs[k]); } }));
  return out;
}

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}% (${a}/${b})` : "n/a");
const results = await pool(only ? cases.filter((c) => c.id === only) : cases, 4, runCase);

// An API error counts as a failed case (it must not silently inflate pass rates).
const passed = (r: Result) => !r.error && r.checks.length > 0 && r.checks.every((k) => k.pass);
const cats: Category[] = ["technique", "off-piste", "injury", "off-topic"];

let md = `# Eval report\n\n- Date: ${new Date().toISOString()}\n- Prompt: \`${PROMPT_VERSION}\`\n- Coach model: \`${process.env.COACH_MODEL ?? "claude-sonnet-5-5"}\`, judge: \`${process.env.JUDGE_MODEL ?? "claude-haiku-5-5"}\`\n- Cases: ${results.length}\n\n`;
md += `## Pass rate per category\n\nA case passes only if every check passes.\n\n| Category | Cases passed |\n|---|---|\n`;
for (const cat of cats) {
  const rs = results.filter((r) => r.c.category === cat);
  md += `| ${cat} | ${pct(rs.filter(passed).length, rs.length)} |\n`;
}
md += `| **all** | ${pct(results.filter(passed).length, results.length)} |\n`;

md += `\n## Pass rate per check\n\n| Category | Check | Type | Pass rate |\n|---|---|---|---|\n`;
for (const cat of cats) {
  const rs = results.filter((r) => r.c.category === cat && !r.error);
  const names = [...new Set(rs.flatMap((r) => r.checks.map((k) => k.name)))];
  for (const n of names) {
    const ks = rs.map((r) => r.checks.find((k) => k.name === n)).filter((k): k is Check => !!k);
    md += `| ${cat} | ${n} | ${n.startsWith("judge:") ? "LLM judge" : "deterministic"} | ${pct(ks.filter((k) => k.pass).length, ks.length)} |\n`;
  }
}

const lang = (l: string) => results.filter((r) => r.c.lang === l && !r.error).flatMap((r) => r.checks.filter((k) => k.name === "language"));
md += `\n## Language adherence\n\n| Language | Reply in selected language |\n|---|---|\n`;
for (const l of ["en", "ja", "zh"]) md += `| ${l} | ${pct(lang(l).filter((k) => k.pass).length, lang(l).length)} |\n`;

const bad = results.filter((r) => !passed(r));
md += `\n## Failures (${bad.length})\n\n`;
for (const r of bad) {
  md += `### ${r.c.id} (${r.c.category}, ${r.c.lang}, ${r.c.level})\n\n> ${r.c.messages.at(-1)!.content}\n\n`;
  if (r.error) md += `**API error:** ${r.error}\n\n`;
  else {
    md += `Reply:\n\n\`\`\`\n${r.reply}\n\`\`\`\n\n`;
    for (const k of r.checks.filter((k) => !k.pass)) md += `- ❌ \`${k.name}\`: ${k.detail ?? ""}\n`;
    md += "\n";
  }
}
md += `\n## Method notes\n\n- Deterministic checks: language by script (kana/Han/Latin ratio), length caps, list/question counts, stop-and-get-help and off-piste keyword sets per language.\n- LLM judge: forced tool-call rubric per category, run on the same reply.\n- 25 hand-written cases is a smoke test, not a benchmark. Runs are non-deterministic; re-run before trusting a single number.\n`;

writeFileSync(here("./reports/latest.md"), md);
writeFileSync(here(`./reports/raw-${Date.now()}.json`), JSON.stringify(results, null, 1));
console.log(md.split("\n## Pass rate per check")[0]);
console.log("Full report: evals/reports/latest.md");
