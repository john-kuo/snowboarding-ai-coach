-- {{DIM}} is replaced by server/src/rag/migrate.ts with the embedder's dimension.
create extension if not exists vector;

create table if not exists rag_meta (key text primary key, value text not null);

create table if not exists documents (
  id           serial primary key,
  slug         text not null,              -- stable id shared by translations, e.g. "fault-catching-edges"
  title        text not null,
  source       text not null unique,       -- file path relative to knowledge/
  lang         text not null,
  level        text not null default 'all',
  tags         text[] not null default '{}',
  content_hash text not null
);
create index if not exists documents_slug_idx on documents (slug);
create index if not exists documents_tags_idx on documents using gin (tags);

create table if not exists chunks (
  id           serial primary key,
  document_id  integer not null references documents(id) on delete cascade,
  ord          integer not null,
  content      text not null,
  lang         text not null,
  level        text not null default 'all',
  content_hash text not null,
  tsv          tsvector not null,
  embedding    vector({{DIM}}) not null,
  unique (document_id, ord)
);
create index if not exists chunks_embedding_hnsw on chunks using hnsw (embedding vector_cosine_ops);
create index if not exists chunks_tsv_gin on chunks using gin (tsv);
create index if not exists chunks_lang_level_idx on chunks (lang, level);
