import type pg from "pg";
import { vec } from "./db.js";
import { rrf } from "./rrf.js";
import { safetyTags, withSafetyFirst } from "./safety.js";
import { ftsConfig, queryTerms } from "./tokenize.js";
import type { Embedder, Lang, Level, Retriever, Source } from "./types.js";

/** Rider level -> chunk levels they may see ("all" is always allowed). Unknown level = no filter. */
export function allowedLevels(level: Level): string[] | null {
  switch (level) {
    case "beginner": return ["beginner", "all"];
    case "intermediate": return ["beginner", "intermediate", "all"];
    case "advanced": return ["intermediate", "advanced", "all"];
    default: return null;
  }
}

export type Mode = "hybrid" | "vector" | "fts";
const POOL = 20; // candidates per ranker before fusion

export function createRetriever(
  pool: pg.Pool,
  embedder: Embedder,
  mode: Mode = "hybrid",
  opts: { safety?: boolean } = {}, // safety:false lets evals measure the rankers on their own
): Retriever {
  const cols = `c.id as chunk_id, d.slug, d.title, c.content, c.lang`;

  async function vectorIds(q: string, langs: Lang[], levels: string[] | null) {
    const [qv] = await embedder.embed([q], "query");
    const r = await pool.query(
      `select c.id from chunks c where c.lang = any($1) and ($2::text[] is null or c.level = any($2))
       order by c.embedding <=> $3::vector limit ${POOL}`,
      [langs, levels, vec(qv)],
    );
    return r.rows.map((x) => x.id as number);
  }

  async function ftsIds(q: string, lang: Lang, langs: Lang[], levels: string[] | null) {
    // each language's chunks are indexed with that language's config, so query each separately
    const ids: { id: number; rank: number }[] = [];
    for (const l of langs) {
      const terms = queryTerms(q, l);
      if (!terms.length) continue;
      const r = await pool.query(
        `select c.id, ts_rank_cd(c.tsv, query) as rank
         from chunks c, to_tsquery('${ftsConfig(l)}', $1) query
         where c.lang = $2 and c.tsv @@ query and ($3::text[] is null or c.level = any($3))
         order by rank desc limit ${POOL}`,
        [terms.join(" | "), l, levels],
      );
      ids.push(...r.rows.map((x) => ({ id: x.id as number, rank: Number(x.rank) })));
    }
    void lang;
    return ids.sort((a, b) => b.rank - a.rank).slice(0, POOL).map((x) => x.id);
  }

  async function safetyChunks(tags: string[], lang: Lang): Promise<Source[]> {
    if (!tags.length) return [];
    // prefer the rider's language, fall back to English per card
    const r = await pool.query(
      `select distinct on (d.slug) ${cols}, c.ord
       from chunks c join documents d on d.id = c.document_id
       where d.tags && $1 and c.lang = any($2) and c.ord = 0
       order by d.slug, (c.lang = $3) desc`,
      [tags, lang === "en" ? ["en"] : [lang, "en"], lang],
    );
    return r.rows.map(toSource(true));
  }

  const toSource = (safety = false) => (x: Record<string, unknown>): Source => ({
    chunkId: x.chunk_id as number,
    slug: x.slug as string,
    title: x.title as string,
    content: x.content as string,
    lang: x.lang as Lang,
    score: 0,
    safety,
  });

  return {
    async retrieve(query, { lang, level, k = 5 }) {
      const levels = allowedLevels(level);
      // ja/zh riders also see English documents (the embedder is multilingual); FTS runs per language
      const langs: Lang[] = lang === "en" ? ["en"] : [lang, "en"];
      const [v, f, safety] = await Promise.all([
        mode === "fts" ? [] : vectorIds(query, langs, levels),
        mode === "vector" ? [] : ftsIds(query, lang, langs, levels),
        opts.safety === false ? [] : safetyChunks(safetyTags(query, lang), lang),
      ]);
      const fused = rrf({ vector: v, fts: f }).slice(0, k + safety.length);
      const rows = fused.length
        ? (await pool.query(
            `select ${cols} from chunks c join documents d on d.id = c.document_id where c.id = any($1)`,
            [fused.map((x) => x.id)],
          )).rows
        : [];
      const byId = new Map(rows.map((x) => [x.chunk_id as number, x]));
      const ranked: Source[] = fused.flatMap((x) => {
        const row = byId.get(x.id);
        return row ? [{ ...toSource()(row), score: x.score, ranks: { vector: x.ranks.vector, fts: x.ranks.fts } }] : [];
      });
      return withSafetyFirst(safety, ranked, k);
    },
  };
}
