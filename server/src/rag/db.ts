import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { Embedder } from "./types.js";

export const databaseUrl = () => process.env.DATABASE_URL ?? "postgres://coach:coach@localhost:5433/coach";
export const makePool = () => new pg.Pool({ connectionString: databaseUrl(), max: 5, connectionTimeoutMillis: 3000 });

/** pgvector wants '[1,2,3]' text. */
export const vec = (v: number[]) => `[${v.join(",")}]`;

/** Apply migrations, sizing the vector column to the embedder. Records the embedder so we never mix models. */
export async function migrate(pool: pg.Pool, embedder: Embedder) {
  for (const f of ["001_rag.sql", "002_memory.sql"]) {
    const sql = readFileSync(fileURLToPath(new URL(`../../migrations/${f}`, import.meta.url)), "utf8");
    await pool.query(sql.replaceAll("{{DIM}}", String(embedder.dim)));
  }
  const cur = await pool.query("select value from rag_meta where key = 'embedder'");
  if (cur.rows[0] && cur.rows[0].value !== embedder.name)
    throw new Error(
      `Database was built with embedder "${cur.rows[0].value}" but you selected "${embedder.name}". ` +
        `Run "npm run db:reset -w server" to start clean, then ingest again.`,
    );
  await pool.query("insert into rag_meta(key, value) values('embedder', $1) on conflict do nothing", [embedder.name]);
}
