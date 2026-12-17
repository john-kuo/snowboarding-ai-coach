import { createHash } from "node:crypto";

export const MIN_TOKENS = 80;
export const MAX_TOKENS = 450;
export const OVERLAP_TOKENS = 40;

/** Rough token estimate without a tokenizer: ~1.3 tokens per English word, ~1 per CJK character. */
export function estimateTokens(text: string): number {
  const cjk = (text.match(/[぀-ヿ㐀-鿿]/g) ?? []).length;
  const words = (text.replace(/[぀-ヿ㐀-鿿]/g, " ").match(/\S+/g) ?? []).length;
  return Math.ceil(words * 1.3 + cjk);
}

export const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

export interface Chunk {
  ord: number;
  content: string;
  hash: string;
}

/** Split a long block on sentence/paragraph-ish boundaries, with a small overlap between pieces. */
function splitLong(text: string): string[] {
  const units = text.split(/(?<=[.!?。！？\n])\s*/).filter((u) => u.trim());
  const out: string[] = [];
  let cur: string[] = [];
  let n = 0;
  for (const u of units) {
    const t = estimateTokens(u);
    if (n + t > MAX_TOKENS && cur.length) {
      out.push(cur.join(" "));
      // overlap: carry the tail units worth ~OVERLAP_TOKENS into the next piece
      const tail: string[] = [];
      let m = 0;
      for (let i = cur.length - 1; i >= 0 && m < OVERLAP_TOKENS; i--) {
        tail.unshift(cur[i]);
        m += estimateTokens(cur[i]);
      }
      cur = tail;
      n = m;
    }
    cur.push(u);
    n += t;
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

/**
 * Chunk a markdown body by heading. Small sections merge into their neighbour, big ones are split with overlap.
 * Every chunk is prefixed with the document title (and its heading) so it makes sense on its own.
 */
export function chunkMarkdown(title: string, body: string): Chunk[] {
  const sections: { heading: string; text: string }[] = [];
  let heading = "";
  let buf: string[] = [];
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) sections.push({ heading, text });
    buf = [];
  };
  for (const line of body.split("\n")) {
    const m = /^#{1,3}\s+(.*)$/.exec(line);
    if (m) {
      flush();
      heading = m[1].trim();
    } else buf.push(line);
  }
  flush();

  // merge undersized sections into the previous one (same document, so context stays coherent)
  const merged: { heading: string; text: string }[] = [];
  for (const s of sections) {
    const prev = merged.at(-1);
    if (prev && estimateTokens(prev.text) < MIN_TOKENS)
      prev.text += `\n\n${s.heading ? s.heading + ": " : ""}${s.text}`;
    else merged.push({ ...s });
  }
  if (merged.length > 1 && estimateTokens(merged.at(-1)!.text) < MIN_TOKENS) {
    const last = merged.pop()!;
    merged.at(-1)!.text += `\n\n${last.heading ? last.heading + ": " : ""}${last.text}`;
  }

  const chunks: Chunk[] = [];
  for (const s of merged) {
    const pieces = estimateTokens(s.text) > MAX_TOKENS ? splitLong(s.text) : [s.text];
    for (const p of pieces) {
      const content = `${title}${s.heading ? " — " + s.heading : ""}\n${p.trim()}`;
      chunks.push({ ord: chunks.length, content, hash: sha(content) });
    }
  }
  return chunks;
}
