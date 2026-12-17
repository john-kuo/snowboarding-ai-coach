import type pg from "pg";
import type { Msg } from "../coach.js";
import { vec } from "../rag/db.js";
import type { Embedder } from "../rag/types.js";
import { assembleMemory, selectFacts } from "./assemble.js";
import type { Summarizer } from "./summarize.js";
import type { Memory } from "./types.js";

export const DUP_SIM = 0.9; // same-kind facts at least this similar are one fact: update, don't add
const MAX_FACTS = 100;
const IDLE_MINUTES = 30;

export function createMemory(
  pool: pg.Pool,
  embedder: Embedder,
  summarize: Summarizer,
  opts: { budget?: number } = {},
): Memory & { sweepIdle(): Promise<number> } {
  async function recall(riderId: string, query: string) {
    const [q] = await embedder.embed([query], "query");
    const [facts, sums] = await Promise.all([
      pool.query(
        `select kind, text, 1 - (embedding <=> $2::vector) as sim from rider_facts
         where rider_id = $1 order by embedding <=> $2::vector limit 50`,
        [riderId, vec(q)],
      ),
      pool.query("select summary from session_summaries where rider_id = $1 order by created_at desc limit 3", [riderId]),
    ]);
    return assembleMemory(
      selectFacts(facts.rows.map((r) => ({ kind: r.kind, text: r.text, sim: Number(r.sim) }))),
      sums.rows.map((r) => r.summary),
      opts.budget,
    );
  }

  async function touch(riderId: string, sessionId: string, messages: Msg[]) {
    await pool.query(
      `insert into sessions (rider_id, session_id, transcript) values ($1, $2, $3)
       on conflict (rider_id, session_id) do update
         set transcript = excluded.transcript, last_at = now(), summarized = false`,
      [riderId, sessionId, JSON.stringify(messages)],
    );
  }

  async function end(riderId: string, sessionId: string) {
    // Claim the session atomically (so the idle sweep and an explicit end can't both run) and clear the transcript.
    const claim = await pool.query(
      `with c as (select rider_id, session_id, transcript from sessions
                  where rider_id = $1 and session_id = $2 and not summarized for update)
       update sessions s set summarized = true, transcript = '[]' from c
       where s.rider_id = c.rider_id and s.session_id = c.session_id returning c.transcript`,
      [riderId, sessionId],
    );
    if (!claim.rows[0]) return;
    const transcript: Msg[] = claim.rows[0].transcript;
    if (!transcript.length) return;
    try {
      const { summary, facts } = await summarize(transcript);
      if (summary.trim())
        await pool.query(
          `insert into session_summaries (rider_id, session_id, summary) values ($1, $2, $3)
           on conflict (rider_id, session_id) do update set summary = excluded.summary, created_at = now()`,
          [riderId, sessionId, summary],
        );
      if (facts.length) {
        const embs = await embedder.embed(facts.map((f) => f.text), "passage");
        for (const [i, f] of facts.entries()) await upsertFact(riderId, f.kind, f.text, embs[i]);
        await pool.query(
          `delete from rider_facts where rider_id = $1 and id not in
             (select id from rider_facts where rider_id = $1 order by updated_at desc limit ${MAX_FACTS})`,
          [riderId],
        );
      }
    } catch (e) {
      // give the transcript back so the next sweep retries
      await pool.query("update sessions set summarized = false, transcript = $3 where rider_id = $1 and session_id = $2", [
        riderId,
        sessionId,
        JSON.stringify(transcript),
      ]);
      throw e;
    }
  }

  async function upsertFact(riderId: string, kind: string, text: string, emb: number[]) {
    const near = await pool.query(
      `select id, 1 - (embedding <=> $3::vector) as sim from rider_facts
       where rider_id = $1 and kind = $2 order by embedding <=> $3::vector limit 1`,
      [riderId, kind, vec(emb)],
    );
    const hit = near.rows[0];
    if (hit && Number(hit.sim) >= DUP_SIM)
      await pool.query("update rider_facts set text = $2, embedding = $3::vector, updated_at = now() where id = $1", [hit.id, text, vec(emb)]);
    else
      await pool.query("insert into rider_facts (rider_id, kind, text, embedding) values ($1, $2, $3, $4::vector)", [
        riderId,
        kind,
        text,
        vec(emb),
      ]);
  }

  async function forget(riderId: string) {
    for (const t of ["rider_facts", "session_summaries", "sessions"]) await pool.query(`delete from ${t} where rider_id = $1`, [riderId]);
  }

  async function sweepIdle() {
    const r = await pool.query(
      `select rider_id, session_id from sessions where not summarized and last_at < now() - make_interval(mins => $1) limit 20`,
      [IDLE_MINUTES],
    );
    let n = 0;
    for (const x of r.rows) {
      try {
        await end(x.rider_id, x.session_id);
        n++;
      } catch (e) {
        console.error("[memory sweep]", e instanceof Error ? e.message : e);
      }
    }
    return n;
  }

  return { recall, touch, end, forget, sweepIdle };
}
