import { createApp } from "./app.js";
import { anthropicStreamer, PROMPT_VERSION } from "./coach.js";
import { openStore } from "./store.js";
import { createMemory } from "./memory/store.js";
import { anthropicSummarizer } from "./memory/summarize.js";
import { makePool, migrate } from "./rag/db.js";
import { makeEmbedder } from "./rag/embedder.js";
import { createRetriever } from "./rag/retrieve.js";

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY missing. Copy .env.example to .env and set it.");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 3001);
// RAG is on unless RAG=off. If Postgres is unreachable at request time the app falls back to no-RAG.
const pool = makePool();
const embedder = makeEmbedder();
const retriever = process.env.RAG === "off" ? undefined : createRetriever(pool, embedder);
// Rider memory is on unless MEMORY=off. If Postgres is unreachable the app answers without it.
const memory = process.env.MEMORY === "off" ? undefined : createMemory(pool, embedder, anthropicSummarizer());
if (memory) {
  migrate(pool, embedder).catch((e) => console.error("[migrate failed]", e instanceof Error ? e.message : e));
  setInterval(() => void memory.sweepIdle().catch(() => {}), 5 * 60_000).unref();
}
const app = createApp({
  retriever,
  memory,
  stream: anthropicStreamer(),
  store: openStore(process.env.DB_PATH ?? "./data/coach.sqlite"),
});
app.listen(port, () => console.log(`coach API on :${port} (prompt ${PROMPT_VERSION}, RAG ${retriever ? "on" : "off"}, memory ${memory ? "on" : "off"})`));
