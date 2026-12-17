import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import matter from "gray-matter";
import { chunkMarkdown, sha } from "./chunk.js";
import { makePool, migrate, vec } from "./db.js";
import { makeEmbedder } from "./embedder.js";
import { ftsConfig, indexText } from "./tokenize.js";
import type { Lang } from "./types.js";

const root = fileURLToPath(new URL("../../../knowledge/", import.meta.url));
const LEVELS = ["all", "beginner", "intermediate", "advanced"];

function* walk(dir: string): Generator<string> {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (p.endsWith(".md")) yield p;
  }
}

const pool = makePool();
const embedder = makeEmbedder();
await migrate(pool, embedder);

const seen: string[] = [];
let embedded = 0, skipped = 0;
for (const file of walk(root)) {
  const source = relative(root, file);
  const { data, content } = matter(readFileSync(file, "utf8"));
  const lang = (data.lang ?? "en") as Lang;
  const level = String(data.level ?? "all");
  if (!data.title || !["en", "ja", "zh"].includes(lang) || !LEVELS.includes(level))
    throw new Error(`${source}: needs title, lang (en|ja|zh) and level (${LEVELS.join("|")})`);
  const slug = source.replace(/^[a-z]{2}\//, "").replace(/\.md$/, "");
  const tags: string[] = data.tags ?? [];
  seen.push(source);

  const chunks = chunkMarkdown(String(data.title), content).map((c) => ({ ...c, hash: sha(`${lang}|${level}|${c.content}`) }));
  const docHash = sha(JSON.stringify([data.title, level, tags, chunks.map((c) => c.hash)]));

  const doc = await pool.query(
    `insert into documents(slug, title, source, lang, level, tags, content_hash) values($1,$2,$3,$4,$5,$6,$7)
     on conflict (source) do update set slug=$1, title=$2, lang=$4, level=$5, tags=$6, content_hash=$7
     returning id`,
    [slug, data.title, source, lang, level, tags, docHash],
  );
  const docId = doc.rows[0].id as number;

  const existing = new Map<number, string>(
    (await pool.query("select ord, content_hash from chunks where document_id = $1", [docId])).rows.map((r) => [r.ord, r.content_hash]),
  );
  const todo = chunks.filter((c) => existing.get(c.ord) !== c.hash);
  skipped += chunks.length - todo.length;
  if (todo.length) {
    const vectors = await embedder.embed(todo.map((c) => c.content), "passage");
    for (const [i, c] of todo.entries()) {
      await pool.query(
        `insert into chunks(document_id, ord, content, lang, level, content_hash, tsv, embedding)
         values($1,$2,$3,$4,$5,$6,to_tsvector('${ftsConfig(lang)}', $7),$8::vector)
         on conflict (document_id, ord) do update set content=$3, lang=$4, level=$5, content_hash=$6, tsv=to_tsvector('${ftsConfig(lang)}', $7), embedding=$8::vector`,
        [docId, c.ord, c.content, lang, level, c.hash, indexText(c.content, lang), vec(vectors[i])],
      );
      embedded++;
    }
  }
  await pool.query("delete from chunks where document_id = $1 and ord >= $2", [docId, chunks.length]);
}
// documents whose files were deleted
await pool.query("delete from documents where not (source = any($1))", [seen]);
const n = await pool.query("select (select count(*) from documents) d, (select count(*) from chunks) c");
console.log(`ingest: ${seen.length} files, ${embedded} chunks embedded, ${skipped} unchanged. DB now has ${n.rows[0].d} documents / ${n.rows[0].c} chunks (${embedder.name}).`);
await pool.end();
