import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import rateLimit from "express-rate-limit";
import { ID_RE, PROMPT_VERSION, PROMPT_VERSION_MEMORY, PROMPT_VERSION_RAG, parseAsk, type AskParams, type Streamer } from "./coach.js";
import { retrievalQuery } from "./rag/query.js";
import type { Memory } from "./memory/types.js";
import type { Retriever } from "./rag/types.js";
import type { Store } from "./store.js";

/** One running Claude call. Retries with the same ID attach to it instead of starting another. */
class Job extends EventEmitter {
  text = "";
}

export function createApp({
  stream,
  store,
  retriever,
  memory,
}: {
  stream: Streamer;
  store: Store;
  retriever?: Retriever;
  memory?: Memory;
}) {
  const app = express();
  const inflight = new Map<string, Job>();
  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", (_req, res) => {
    res.set("Cache-Control", "no-store").json({ ok: true, promptVersion: PROMPT_VERSION });
  });

  async function retrieveFor(p: AskParams) {
    if (!retriever) return undefined;
    try {
      return await retriever.retrieve(retrievalQuery(p.messages), { lang: p.lang, level: p.level, k: 5 });
    } catch (e) {
      console.error("[retrieve failed, falling back to no-RAG]", e instanceof Error ? e.message : e);
      return undefined;
    }
  }

  async function recallFor(riderId: string | undefined, p: AskParams) {
    if (!memory || !riderId) return undefined;
    try {
      return await memory.recall(riderId, retrievalQuery(p.messages));
    } catch (e) {
      console.error("[memory recall failed, continuing without]", e instanceof Error ? e.message : e);
      return undefined;
    }
  }

  function start(id: string, params: AskParams, riderId?: string, sessionId?: string): Job {
    const job = new Job();
    inflight.set(id, job);
    void (async () => {
      try {
        // Retrieval is best-effort: if the DB is down we still answer, with the plain v1 prompt.
        const [sources, mem] = await Promise.all([retrieveFor(params), recallFor(riderId, params)]);
        for await (const d of stream({ ...params, sources, memory: mem })) {
          job.text += d;
          job.emit("delta", d);
        }
        if (!job.text.trim()) throw new Error("empty answer");
        store.put(id, job.text); // persist before announcing, so later retries hit the store
        if (memory && riderId && sessionId)
          memory
            .touch(riderId, sessionId, [...params.messages, { role: "assistant", content: job.text }])
            .catch((e) => console.error("[memory touch failed]", e instanceof Error ? e.message : e));
        inflight.delete(id);
        job.emit("end");
      } catch (e) {
        console.error(`[ask ${id}]`, e instanceof Error ? e.message : e);
        inflight.delete(id); // failures aren't cached: a retry runs again
        job.emit("fail");
      }
    })();
    return job;
  }

  app.post(
    "/api/ask",
    rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }),
    (req, res) => {
      const parsed = parseAsk(req.body);
      if (typeof parsed === "string") return void res.status(400).json({ error: parsed });
      const { id, params, riderId, sessionId } = parsed;

      res.set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "X-Prompt-Version": memory
          ? `${PROMPT_VERSION_MEMORY} (fallback ${PROMPT_VERSION_RAG}/${PROMPT_VERSION})`
          : retriever
            ? `${PROMPT_VERSION_RAG} (fallback ${PROMPT_VERSION})`
            : PROMPT_VERSION,
      });
      res.flushHeaders();
      const send = (o: object) => res.write(`data: ${JSON.stringify(o)}\n\n`);

      const done = store.get(id);
      if (done !== undefined) {
        send({ t: "delta", text: done });
        send({ t: "done", replay: true });
        return void res.end();
      }

      const job = inflight.get(id) ?? start(id, params, riderId, sessionId);
      if (job.text) send({ t: "delta", text: job.text });
      const onDelta = (text: string) => send({ t: "delta", text });
      const onEnd = () => (send({ t: "done" }), res.end());
      const onFail = () => (send({ t: "error" }), res.end());
      job.on("delta", onDelta).once("end", onEnd).once("fail", onFail);
      // Client went away: stop listening, but let the job finish so the retry gets a stored answer.
      res.on("close", () => {
        job.off("delta", onDelta).off("end", onEnd).off("fail", onFail);
      });
    },
  );

  const limit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });

  // The client calls this when the rider closes the app. The idle sweep covers the case where it never arrives.
  app.post("/api/session/end", limit, (req, res) => {
    const { riderId, sessionId } = req.body ?? {};
    if (typeof riderId !== "string" || typeof sessionId !== "string" || !ID_RE.test(riderId) || !ID_RE.test(sessionId))
      return void res.status(400).json({ error: "bad id" });
    res.status(202).json({ ok: true });
    void memory?.end(riderId, sessionId).catch((e) => console.error("[memory end failed]", e instanceof Error ? e.message : e));
  });

  // "Forget me". The rider ID is a random 128-bit secret held only by that browser, so knowing it is the credential.
  app.delete("/api/rider", limit, async (req, res) => {
    const riderId = req.get("x-rider-id");
    if (!riderId || !ID_RE.test(riderId)) return void res.status(400).json({ error: "bad id" });
    try {
      await memory?.forget(riderId);
      res.json({ ok: true });
    } catch (e) {
      console.error("[forget failed]", e instanceof Error ? e.message : e);
      res.status(500).json({ error: "could not forget; try again" });
    }
  });

  const dist = fileURLToPath(new URL("../../client/dist", import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(`${dist}/index.html`));
  }
  return app;
}
