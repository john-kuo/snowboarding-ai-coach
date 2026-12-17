-- {{DIM}} is replaced by migrate() with the embedder's dimension.
-- rider_id is a random client-generated UUID: no account, no personal data.
create table if not exists sessions (
  rider_id    text not null,
  session_id  text not null,
  transcript  jsonb not null default '[]',   -- cleared as soon as the session is summarized
  last_at     timestamptz not null default now(),
  summarized  boolean not null default false,
  primary key (rider_id, session_id)
);
create index if not exists sessions_idle_idx on sessions (last_at) where not summarized;

create table if not exists session_summaries (
  rider_id    text not null,
  session_id  text not null,
  summary     text not null,
  created_at  timestamptz not null default now(),
  primary key (rider_id, session_id)
);

create table if not exists rider_facts (
  id          serial primary key,
  rider_id    text not null,
  kind        text not null,
  text        text not null,
  embedding   vector({{DIM}}) not null,
  updated_at  timestamptz not null default now()
);
create index if not exists rider_facts_rider_idx on rider_facts (rider_id);
