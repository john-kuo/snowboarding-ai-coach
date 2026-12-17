export type Lang = "en" | "ja" | "zh";
export type Level = "unknown" | "beginner" | "intermediate" | "advanced";

/** A retrieved chunk handed to the model as a citable source. */
export interface Source {
  chunkId: number;
  slug: string;
  title: string;
  content: string;
  lang: Lang;
  score: number;
  /** 1-based rank in each ranker that returned it (debugging / evals). */
  ranks?: { vector?: number; fts?: number };
  /** Forced in by the safety-first rule rather than found by ranking. */
  safety?: boolean;
}

export interface Retriever {
  retrieve(query: string, opts: { lang: Lang; level: Level; k?: number }): Promise<Source[]>;
}

export interface Embedder {
  readonly name: string;
  readonly dim: number;
  embed(texts: string[], kind: "query" | "passage"): Promise<number[][]>;
}
