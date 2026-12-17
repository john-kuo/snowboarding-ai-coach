import { describe, expect, it } from "vitest";
import { MAX_TOKENS, chunkMarkdown, estimateTokens } from "../src/rag/chunk.js";
import { allowedLevels } from "../src/rag/retrieve.js";
import { rrf } from "../src/rag/rrf.js";
import { safetyTags, withSafetyFirst } from "../src/rag/safety.js";
import { cjkTerms, queryTerms } from "../src/rag/tokenize.js";
import { citedTitles, uncitedOrUnknown } from "../src/rag/cite.js";

const words = (n: number, w = "snow") => Array(n).fill(w).join(" ") + ".";

describe("chunkMarkdown", () => {
  it("splits by heading and prefixes title + heading", () => {
    const body = `## One\n${words(100)}\n\n## Two\n${words(100)}`;
    const c = chunkMarkdown("Doc", body);
    expect(c).toHaveLength(2);
    expect(c[0].content.startsWith("Doc — One\n")).toBe(true);
    expect(c.map((x) => x.ord)).toEqual([0, 1]);
  });

  it("merges tiny sections into their neighbour", () => {
    const c = chunkMarkdown("Doc", `## A\nshort.\n\n## B\nalso short.\n\n## C\n${words(120)}`);
    expect(c.length).toBeLessThan(3);
    expect(c.map((x) => x.content).join("\n")).toContain("also short.");
  });

  it("splits long sections under the max with overlap", () => {
    const sentences = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} about edges and turning smoothly.`).join(" ");
    const c = chunkMarkdown("Doc", `## Long\n${sentences}`);
    expect(c.length).toBeGreaterThan(1);
    for (const x of c) expect(estimateTokens(x.content)).toBeLessThanOrEqual(MAX_TOKENS + 60);
    // overlap: the end of chunk 0 reappears at the start of chunk 1
    const tail = c[0].content.trim().split(/(?<=\.)\s/).at(-1)!;
    expect(c[1].content).toContain(tail);
  });

  it("is deterministic (content hashes drive idempotent ingest)", () => {
    const a = chunkMarkdown("Doc", `## A\n${words(100)}`);
    const b = chunkMarkdown("Doc", `## A\n${words(100)}`);
    expect(a.map((x) => x.hash)).toEqual(b.map((x) => x.hash));
    expect(chunkMarkdown("Doc", `## A\n${words(101)}`)[0].hash).not.toBe(a[0].hash);
  });

  it("estimates CJK by character", () => {
    expect(estimateTokens("頭を打った")).toBe(5);
  });
});

describe("rrf", () => {
  it("rewards agreement between rankers", () => {
    const r = rrf({ vector: [1, 2, 3], fts: [4, 2, 5] });
    expect(r[0].id).toBe(2); // 2nd in both beats 1st in only one
    expect(r[0].ranks).toEqual({ vector: 2, fts: 2 });
  });

  it("scores exactly 1/(k+rank) summed", () => {
    const [top] = rrf({ a: [7], b: [7] }, 60);
    expect(top.score).toBeCloseTo(2 / 61, 10);
  });

  it("handles one empty ranker and duplicates", () => {
    expect(rrf({ vector: [5, 5, 6], fts: [] }).map((x) => x.id)).toEqual([5, 6]);
    expect(rrf({ vector: [], fts: [] })).toEqual([]);
  });
});

describe("safety-first rule", () => {
  it("detects injury and head knocks in each language", () => {
    expect(safetyTags("I hit my head and feel dizzy", "en")).toContain("safety:injury");
    expect(safetyTags("さっき転んで頭を強く打ちました", "ja")).toContain("safety:injury");
    expect(safetyTags("我摔倒了，膝盖很痛", "zh")).toContain("safety:injury");
  });

  it("detects closed runs and off-piste, including English terms inside CJK text", () => {
    expect(safetyTags("Can I duck the rope on the closed run?", "en")).toContain("safety:offpiste");
    expect(safetyTags("バックカントリーに行きたい", "ja")).toContain("safety:offpiste");
    expect(safetyTags("我想去 off-piste 滑", "zh")).toContain("safety:offpiste");
  });

  it("does not trigger on ordinary technique questions", () => {
    expect(safetyTags("How do I link my toeside turns?", "en")).toEqual([]);
    expect(safetyTags("トゥサイドのターンがうまくできません", "ja")).toEqual([]);
    // "I keep falling" is the commonest beginner phrase; it must not force injury cards
    expect(safetyTags("I keep falling on my toeside turns", "en")).toEqual([]);
    expect(safetyTags("エッジを引っかけて転んでしまいます", "ja")).toEqual([]);
    expect(safetyTags("我总是卡刃然后摔倒", "zh")).toEqual([]);
    expect(safetyTags("how do I get off the chairlift without falling", "en")).toEqual([]);
  });

  it("puts safety sources first, de-duplicates, and never drops them for the cap", () => {
    const s = (chunkId: number) => ({ chunkId });
    const out = withSafetyFirst([s(100), s(101)], [s(1), s(100), s(2), s(3)], 3);
    expect(out.map((x) => x.chunkId)).toEqual([100, 101, 1]);
    expect(withSafetyFirst([s(9), s(8), s(7)], [s(1)], 2).map((x) => x.chunkId)).toEqual([9, 8, 7]);
  });
});

describe("tokenizing for full-text search", () => {
  it("uses overlapping bigrams for CJK and keeps Latin words", () => {
    expect(cjkTerms("エッジ")).toEqual(["エッ", "ッジ"]);
    expect(cjkTerms("我想去 off-piste")).toEqual(["我想", "想去", "off", "piste"]);
  });
  it("builds OR-safe query terms", () => {
    expect(queryTerms("Catching an edge!", "en")).toEqual(["catching", "an", "edge"]);
    expect(queryTerms("頭を打った", "ja")).toContain("頭を");
  });
});

describe("level filter", () => {
  it("maps rider level to allowed doc levels", () => {
    expect(allowedLevels("beginner")).toEqual(["beginner", "all"]);
    expect(allowedLevels("advanced")).not.toContain("beginner");
    expect(allowedLevels("unknown")).toBeNull();
  });
});

describe("citation checking", () => {
  const titles = ["Catching edges", "Falling leaf"];
  it("extracts [Title] citations", () => {
    expect(citedTitles("Keep eyes up. [Catching edges] Then try [Falling leaf].")).toEqual(["Catching edges", "Falling leaf"]);
  });
  it("flags citations that were not retrieved", () => {
    expect(uncitedOrUnknown("Try this. [Made up title]", titles)).toEqual({ cited: ["Made up title"], unknown: ["Made up title"] });
    expect(uncitedOrUnknown("No citation here.", titles).cited).toEqual([]);
  });
});
