import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { parseAsk, type Streamer } from "../src/coach.js";
import { openStore } from "../src/store.js";
import type { Retriever, Source } from "../src/rag/types.js";

const servers: { close(): void }[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.close()));

function boot(stream: Streamer, retriever?: Retriever) {
  const server = createApp({ stream, store: openStore(), retriever }).listen(0);
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const body = (id: string) =>
  JSON.stringify({ id, lang: "en", messages: [{ role: "user", content: "I catch my heelside edge" }] });
const ask = (url: string, id: string) =>
  fetch(`${url}/api/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: body(id) });

async function text(res: Response) {
  const raw = await res.text();
  return raw
    .split("\n\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l.slice(6)));
}

describe("POST /api/ask dedupe", () => {
  it("calls the model once per id and replays on retry", async () => {
    let calls = 0;
    const url = boot(async function* () {
      calls++;
      yield "Eyes up. ";
      yield "Flat base.";
    });
    const first = await text(await ask(url, "req-00000001"));
    const retry = await text(await ask(url, "req-00000001"));
    expect(calls).toBe(1);
    expect(first.map((e) => e.text ?? e.t).join("")).toContain("Eyes up. Flat base.");
    expect(retry).toEqual([{ t: "delta", text: "Eyes up. Flat base." }, { t: "done", replay: true }]);
  });

  it("concurrent retry attaches to the in-flight call", async () => {
    let calls = 0;
    const url = boot(async function* () {
      calls++;
      yield "a";
      await new Promise((r) => setTimeout(r, 50));
      yield "b";
    });
    const [x, y] = await Promise.all([ask(url, "req-00000002"), ask(url, "req-00000002")]);
    const [ex, ey] = [await text(x), await text(y)];
    expect(calls).toBe(1);
    for (const e of [ex, ey]) expect(e.filter((v) => v.t === "delta").map((v) => v.text).join("")).toBe("ab");
  });

  it("does not cache failures", async () => {
    let calls = 0;
    const url = boot(async function* () {
      calls++;
      if (calls === 1) throw new Error("boom");
      yield "ok";
    });
    const a = await text(await ask(url, "req-00000003"));
    const b = await text(await ask(url, "req-00000003"));
    expect(a.at(-1)).toEqual({ t: "error" });
    expect(b.at(-1)).toEqual({ t: "done" });
    expect(calls).toBe(2);
  });

  it("passes retrieved sources to the model, and falls back to no sources if retrieval fails", async () => {
    const seen: (Source[] | undefined)[] = [];
    const stream: Streamer = async function* (p) {
      seen.push(p.sources);
      yield "ok";
    };
    const src: Source = { chunkId: 1, slug: "s", title: "Catching edges", content: "c", lang: "en", score: 1 };
    const good: Retriever = { retrieve: async () => [src] };
    const bad: Retriever = { retrieve: async () => { throw new Error("db down"); } };
    await text(await ask(boot(stream, good), "req-00000005"));
    await text(await ask(boot(stream, bad), "req-00000006"));
    expect(seen).toEqual([[src], undefined]);
  });

  it("rejects bad input", () => {
    expect(parseAsk({ id: "x", lang: "en", messages: [] })).toBe("bad id");
    expect(parseAsk({ id: "req-00000004", lang: "fr", messages: [] })).toBe("bad lang");
    expect(
      parseAsk({ id: "req-00000004", lang: "en", messages: [{ role: "assistant", content: "hi" }] }),
    ).toBe("roles must alternate from user");
  });
});
