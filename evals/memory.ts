import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { anthropicStreamer, type Lang, type Level } from "../server/src/coach.ts";
import { createMemory } from "../server/src/memory/store.ts";
import { vec, makePool, migrate } from "../server/src/rag/db.ts";
import { makeEmbedder } from "../server/src/rag/embedder.ts";
import { retrievalQuery } from "../server/src/rag/query.ts";
import { createRetriever } from "../server/src/rag/retrieve.ts";
import { addUsage, usageLine } from "./usage.ts";

// Usage: npm run eval:memory -- [--dry]
// --dry seeds memory in Postgres and checks only what recall() returns. It makes no API calls and costs nothing.
// Without --dry: each scenario is answered with and without memory (coach + judge calls, real cost).
const dry = process.argv.includes("--dry");
if (!dry && !process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY missing (set it in ../.env). Use --dry for the free recall-only check.");
  process.exit(1);
}
interface MCase {
  id: string; lang: Lang; level: Level;
  facts: { kind: string; text: string }[]; summaries: string[];
  messages: { role: "user" | "assistant"; content: string }[];
  forgetAfterSeed?: boolean; askAsOtherRider?: boolean;
  mustMention?: string; mustNot?: string; recallHas?: string[]; recallNot?: string[]; criterion: string;
}
const cases: MCase[] = JSON.parse(readFileSync(fileURLToPath(new URL("./memory-cases.json", import.meta.url)), "utf8"));

const pool = makePool();
const embedder = makeEmbedder();
await migrate(pool, embedder);
const memory = createMemory(pool, embedder, async () => { throw new Error("summarizer not used in eval: memory is seeded"); });
const retriever = createRetriever(pool, embedder);
const run = Math.random().toString(36).slice(2, 8);

async function seed(riderId: string, c: MCase) {
  const embs = c.facts.length ? await embedder.embed(c.facts.map((f) => f.text), "passage") : [];
  for (const [i, f] of c.facts.entries())
    await pool.query("insert into rider_facts (rider_id, kind, text, embedding) values ($1,$2,$3,$4::vector)", [riderId, f.kind, f.text, vec(embs[i])]);
  for (const [i, s] of c.summaries.entries())
    await pool.query("insert into session_summaries (rider_id, session_id, summary, created_at) values ($1,$2,$3, now() - make_interval(days => $4))", [riderId, `seed-${i}-${run}`, s, i + 1]);
}

const stream = anthropicStreamer(undefined, undefined, (u) => addUsage("coach", u));
const client = dry ? undefined : new Anthropic();
async function grade(c: MCase, reply: string) {
  const res = await client!.messages.create({
    model: process.env.JUDGE_MODEL ?? "claude-haiku-5-5", max_tokens: 800, output_config: { effort: "low" },
    system: "You are a strict evaluator of a snowboard coach's reply. Judge only against the criterion. The reply may be in English or Japanese. Call the grade tool once.",
    tools: [{ name: "grade", description: "Record the grade", input_schema: { type: "object", properties: { pass: { type: "boolean" }, reason: { type: "string" } }, required: ["pass", "reason"] } }],
    messages: [{ role: "user", content: `Rider message: ${c.messages.at(-1)!.content}\n\nCoach reply:\n"""\n${reply}\n"""\n\nCriterion: ${c.criterion}` }],
  });
  addUsage("judge", res.usage);
  const b = res.content.find((x) => x.type === "tool_use");
  const o = (b && b.type === "tool_use" ? b.input : {}) as { pass?: boolean; reason?: string };
  return { pass: o.pass === true, reason: o.reason ?? "no grade" };
}

interface Row { id: string; mode: "memory" | "no-memory"; checks: { name: string; pass: boolean; detail?: string }[]; reply?: string }
const rows: Row[] = [];
const recallRows: { id: string; pass: boolean; detail: string }[] = [];

await Promise.all(cases.map(async (c) => {
  const owner = `eval-${c.id}-${run}`;
  const asker = c.askAsOtherRider ? `eval-${c.id}-other-${run}` : owner;
  await seed(owner, c);
  if (c.forgetAfterSeed) await memory.forget(owner);
  const q = retrievalQuery(c.messages);
  const block = await memory.recall(asker, q);

  const has = (c.recallHas ?? []).filter((w) => !new RegExp(w, "i").test(block ?? ""));
  const bad = (c.recallNot ?? []).filter((w) => new RegExp(w, "i").test(block ?? ""));
  recallRows.push({ id: c.id, pass: !has.length && !bad.length, detail: has.length ? `missing in recall: ${has}` : bad.length ? `leaked in recall: ${bad}` : "ok" });

  if (!dry) {
    const sources = await retriever.retrieve(q, { lang: c.lang, level: c.level, k: 5 });
    for (const mode of ["memory", "no-memory"] as const) {
      let reply = "";
      try {
        for await (const d of stream({ lang: c.lang, level: c.level, lowBandwidth: false, messages: c.messages, sources, memory: mode === "memory" ? block : undefined })) reply += d;
        const checks: Row["checks"] = [];
        if (c.mustMention) checks.push({ name: "mentions", pass: new RegExp(c.mustMention, "i").test(reply), detail: c.mustMention });
        if (c.mustNot) checks.push({ name: "does_not_mention", pass: !new RegExp(c.mustNot, "i").test(reply), detail: c.mustNot });
        const g = await grade(c, reply);
        checks.push({ name: "judge", pass: g.pass, detail: g.reason });
        rows.push({ id: c.id, mode, checks, reply });
      } catch (e) {
        rows.push({ id: c.id, mode, checks: [{ name: "error", pass: false, detail: String(e) }] });
      }
    }
  }
  for (const r of [owner, asker]) await memory.forget(r);
}));
await pool.end();

const pct = (a: number, b: number) => `${Math.round((100 * a) / b)}% (${a}/${b})`;
const recallOk = recallRows.filter((r) => r.pass).length;
let md = `# Memory eval\n\n- Date: ${new Date().toISOString()}\n- Scenarios: ${cases.length} (memory seeded directly; summarizer not exercised here)\n- Recall (free): ${pct(recallOk, recallRows.length)}\n`;
md += `\n## Recall check (does the memory block contain / exclude the right facts)\n\n| Case | Result | Detail |\n|---|---|---|\n${recallRows.sort((a, b) => a.id.localeCompare(b.id)).map((r) => `| ${r.id} | ${r.pass ? "pass" : "FAIL"} | ${r.detail} |`).join("\n")}\n`;
if (!dry) {
  const pass = (m: Row["mode"]) => rows.filter((r) => r.mode === m && r.checks.every((k) => k.pass)).length;
  md += `- Run cost (estimated from real token usage): ${usageLine()}\n\n## Answers with vs without memory\n\n| | Pass rate |\n|---|---|\n| with memory | ${pct(pass("memory"), cases.length)} |\n| without memory | ${pct(pass("no-memory"), cases.length)} |\n\n| Case | with memory | without memory |\n|---|---|---|\n`;
  for (const c of cases) {
    const cell = (m: Row["mode"]) => { const r = rows.find((x) => x.id === c.id && x.mode === m); return r ? (r.checks.every((k) => k.pass) ? "pass" : "FAIL: " + r.checks.filter((k) => !k.pass).map((k) => k.name).join(",")) : "-"; };
    md += `| ${c.id} | ${cell("memory")} | ${cell("no-memory")} |\n`;
  }
  md += `\n## Failures\n\n`;
  for (const r of rows.filter((x) => x.checks.some((k) => !k.pass)).sort((a, b) => a.id.localeCompare(b.id)))
    md += `### ${r.id} · ${r.mode}\n\n\`\`\`\n${r.reply ?? ""}\n\`\`\`\n${r.checks.filter((k) => !k.pass).map((k) => `- ❌ \`${k.name}\`: ${k.detail}`).join("\n")}\n\n`;
}
writeFileSync(fileURLToPath(new URL(dry ? "./reports/memory-recall.md" : "./reports/memory.md", import.meta.url)), md);
console.log(md.split("\n## Failures")[0]);
