import { PermanentError, type Send } from "./sync";

const STALL_MS = 20_000;

/** POST /api/ask and read the SSE stream. Same item.id on every retry = server never double-answers. */
export const sendAsk: Send = async (item, history, onDelta) => {
  const ctl = new AbortController();
  let stall = setTimeout(() => ctl.abort(), STALL_MS);
  const poke = () => {
    clearTimeout(stall);
    stall = setTimeout(() => ctl.abort(), STALL_MS);
  };
  try {
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: ctl.signal,
      body: JSON.stringify({
        id: item.id,
        lang: item.lang,
        level: item.level,
        lowBandwidth: item.lowBandwidth,
        messages: [...history, { role: "user", content: item.question }],
      }),
    });
    // 4xx (except 429) = our request is bad; retrying the same bytes won't fix it
    if (res.status >= 400 && res.status < 500 && res.status !== 429)
      throw new PermanentError(`HTTP ${res.status}`);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      poke();
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.t === "delta") onDelta((text += ev.text));
        else if (ev.t === "done") return text;
        else if (ev.t === "error") throw new Error("server error");
      }
    }
    throw new Error("stream ended early"); // connection dropped mid-answer: retry same id
  } finally {
    clearTimeout(stall);
  }
};

/** navigator.onLine only knows about the radio, not whether the internet is reachable. */
export async function ping(timeoutMs = 4000): Promise<boolean> {
  try {
    const r = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    return r.ok;
  } catch {
    return false;
  }
}
