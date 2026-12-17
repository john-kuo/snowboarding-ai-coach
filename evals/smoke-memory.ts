// Free pipeline check against real Postgres with a fake summarizer: touch -> end -> dedupe -> sweep -> forget.
import { createMemory } from "../server/src/memory/store.ts";
import { makePool, migrate } from "../server/src/rag/db.ts";
import { makeEmbedder } from "../server/src/rag/embedder.ts";
import assert from "node:assert/strict";
const pool = makePool(), emb = makeEmbedder();
await migrate(pool, emb);
let n = 0;
const texts = ["Rider sprained their left knee in November.", "Rider has a sprained left knee from November."];
const m = createMemory(pool, emb, async () => ({ summary: `session ${++n}`, facts: [{ kind: "injury", text: texts[Math.min(n - 1, 1)] }] }));
const r = "smoke-rider-" + Date.now();
const count = async (t: string) => Number((await pool.query(`select count(*) from ${t} where rider_id=$1`, [r])).rows[0].count);
await m.touch(r, "sess-aaaaaaaa", [{ role: "user", content: "my knee hurts" }, { role: "assistant", content: "rest" }]);
await m.end(r, "sess-aaaaaaaa");
await m.end(r, "sess-aaaaaaaa"); // second end is a no-op (already claimed)
assert.equal(n, 1); assert.equal(await count("rider_facts"), 1);
assert.deepEqual((await pool.query("select transcript from sessions where rider_id=$1", [r])).rows[0].transcript, []); // transcript cleared
await m.touch(r, "sess-bbbbbbbb", [{ role: "user", content: "knee again" }]);
await m.end(r, "sess-bbbbbbbb");
assert.equal(await count("rider_facts"), 1, "near-duplicate fact updated, not added");
assert.equal(await count("session_summaries"), 2);
await m.touch(r, "sess-cccccccc", [{ role: "user", content: "x" }]);
await pool.query("update sessions set last_at = now() - interval '2 hours' where session_id='sess-cccccccc'");
assert.ok((await m.sweepIdle()) >= 1); assert.equal(await count("session_summaries"), 3);
console.log((await m.recall(r, "faster carving"))?.split("\n").slice(0, 8).join("\n"));
await m.forget(r);
for (const t of ["rider_facts", "session_summaries", "sessions"]) assert.equal(await count(t), 0);
await pool.end(); console.log("memory pipeline OK");
