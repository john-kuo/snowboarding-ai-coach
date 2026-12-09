import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { openQueue, type NewItem, type Queue } from "../src/queue";
import { PermanentError, backoffMs, buildHistory, createSyncer, type Send } from "../src/sync";

const q = (question: string, extra: Partial<NewItem> = {}): NewItem => ({
  question,
  lang: "en",
  level: "unknown",
  lowBandwidth: false,
  ...extra,
});

let queue: Queue;
let t: number;
beforeEach(async () => {
  queue = await openQueue(`test-${Math.random()}`);
  t = 1_000_000;
});
const syncer = (send: Send) => createSyncer({ queue, send, now: () => t });

describe("queue", () => {
  it("mints a stable unique id per question and keeps oldest-first order", async () => {
    const a = await queue.add(q("one"));
    const b = await queue.add(q("two"));
    expect(a.id).not.toBe(b.id);
    expect((await queue.list()).map((i) => i.question)).toEqual(["one", "two"]);
    expect(a.status).toBe("pending");
  });

  it("enqueue with an existing id is a no-op (no duplicate)", async () => {
    await queue.add(q("one", { id: "same-id-1" }));
    await queue.add(q("one again", { id: "same-id-1" }));
    const all = await queue.list();
    expect(all).toHaveLength(1);
    expect(all[0].question).toBe("one");
  });

  it("recoverStuck resets 'sending' items left by a crash", async () => {
    const a = await queue.add(q("one"));
    await queue.update(a.id, { status: "sending" });
    await queue.recoverStuck();
    expect((await queue.list())[0].status).toBe("pending");
  });
});

describe("sync", () => {
  it("flushes queued questions in order when back online", async () => {
    await queue.add(q("first"));
    await queue.add(q("second"));
    const order: string[] = [];
    const r = await syncer(async (item) => (order.push(item.question), `answer to ${item.question}`)).flush();
    expect(order).toEqual(["first", "second"]);
    expect(r.sent).toBe(2);
    const all = await queue.list();
    expect(all.map((i) => i.status)).toEqual(["done", "done"]);
    expect(all[1].answer).toBe("answer to second");
  });

  it("retry after a lost response reuses the same id, so the server sees one request", async () => {
    const a = await queue.add(q("catching edges"));
    // fake server with the same dedupe contract as POST /api/ask
    const processed = new Map<string, string>();
    let drop = true;
    const send: Send = async (item) => {
      if (!processed.has(item.id)) processed.set(item.id, "Eyes up.");
      if (drop) throw new Error("network dropped after server processed it");
      return processed.get(item.id)!;
    };
    const s = syncer(send);

    const first = await s.flush();
    expect(first.sent).toBe(0);
    expect((await queue.list())[0]).toMatchObject({ status: "pending", attempts: 1 });

    drop = false;
    t += backoffMs(1) + 1;
    const second = await s.flush();
    expect(second.sent).toBe(1);
    expect(processed.size).toBe(1);
    expect(processed.has(a.id)).toBe(true);
    expect((await queue.list())[0]).toMatchObject({ status: "done", answer: "Eyes up." });
  });

  it("backs off exponentially and does not retry before nextAttemptAt", async () => {
    await queue.add(q("one"));
    let calls = 0;
    const s = syncer(async () => {
      calls++;
      throw new Error("offline");
    });
    const r1 = await s.flush();
    expect(r1.retryAt).toBe(t + backoffMs(1));
    await s.flush(); // too early
    expect(calls).toBe(1);
    t = r1.retryAt!;
    const r2 = await s.flush();
    expect(calls).toBe(2);
    expect(r2.retryAt).toBe(t + backoffMs(2));
    expect(backoffMs(20)).toBe(60_000);
  });

  it("a retryable failure stops the run so later items keep their order", async () => {
    await queue.add(q("one"));
    await queue.add(q("two"));
    const seen: string[] = [];
    await syncer(async (item) => {
      seen.push(item.question);
      throw new Error("offline");
    }).flush();
    expect(seen).toEqual(["one"]);
  });

  it("a permanent (4xx) failure is marked failed, not retried, and doesn't block the rest", async () => {
    await queue.add(q("bad"));
    await queue.add(q("good"));
    const s = syncer(async (item) => {
      if (item.question === "bad") throw new PermanentError("HTTP 400");
      return "ok";
    });
    const r = await s.flush();
    expect(r.sent).toBe(1);
    expect((await queue.list()).map((i) => i.status)).toEqual(["failed", "done"]);
    // user retry resets it with the same id
    const [bad] = await queue.list();
    await s.retry(bad.id);
    expect((await queue.list())[0]).toMatchObject({ id: bad.id, status: "pending", attempts: 0 });
  });

  it("concurrent flush calls share one run (no double send)", async () => {
    await queue.add(q("one"));
    let calls = 0;
    const s = syncer(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return "ok";
    });
    await Promise.all([s.flush(), s.flush(), s.flush()]);
    expect(calls).toBe(1);
  });

  it("recovers an item stuck in 'sending' and re-sends it with the same id", async () => {
    const a = await queue.add(q("one"));
    await queue.update(a.id, { status: "sending" });
    const ids: string[] = [];
    await syncer(async (item) => (ids.push(item.id), "ok")).flush();
    expect(ids).toEqual([a.id]);
  });

  it("passes earlier answered turns as history, not pending ones", async () => {
    const a = await queue.add(q("a"));
    await queue.update(a.id, { status: "done", answer: "A" });
    await queue.add(q("b")); // pending
    const c = await queue.add(q("c"));
    const hist = buildHistory(await queue.list(), c);
    expect(hist).toEqual([
      { role: "user", content: "a" },
      { role: "assistant", content: "A" },
    ]);
  });

  it("reports streaming deltas per item", async () => {
    const a = await queue.add(q("one"));
    const got: [string, string][] = [];
    const s = createSyncer({
      queue,
      now: () => t,
      onDelta: (id, text) => got.push([id, text]),
      send: async (_i, _h, onDelta) => (onDelta("Eyes"), onDelta("Eyes up"), "Eyes up"),
    });
    await s.flush();
    expect(got).toEqual([[a.id, "Eyes"], [a.id, "Eyes up"]]);
  });
});
