import { DatabaseSync } from "node:sqlite";

/**
 * Completed answers keyed by client-generated request ID. A retry of a finished ID
 * is replayed from here, so Claude is called once per ID, even across restarts.
 */
export function openStore(path = ":memory:", ttlMs = 7 * 24 * 3600 * 1000) {
  const db = new DatabaseSync(path);
  db.exec(
    "create table if not exists answers(id text primary key, answer text not null, created_at integer not null)",
  );
  // ponytail: prune at startup only; add a timer if the process runs for weeks
  db.prepare("delete from answers where created_at < ?").run(Date.now() - ttlMs);
  const get = db.prepare("select answer from answers where id = ?");
  const put = db.prepare("insert or ignore into answers(id, answer, created_at) values(?, ?, ?)");
  return {
    get: (id: string) => (get.get(id) as { answer: string } | undefined)?.answer,
    put: (id: string, answer: string) => void put.run(id, answer, Date.now()),
  };
}
export type Store = ReturnType<typeof openStore>;
