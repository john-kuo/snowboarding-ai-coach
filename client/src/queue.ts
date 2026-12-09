import { openDB, type IDBPDatabase } from "idb";

export type Lang = "en" | "ja" | "zh";
export type Level = "unknown" | "beginner" | "intermediate" | "advanced";
export type Status = "pending" | "sending" | "done" | "failed";

/** One rider question. `id` is minted once, at enqueue, and reused by every retry. */
export interface Item {
  id: string;
  question: string;
  lang: Lang;
  level: Level;
  lowBandwidth: boolean;
  createdAt: number;
  status: Status;
  answer: string;
  attempts: number;
  nextAttemptAt: number;
  error?: string;
}

export type NewItem = Pick<Item, "question" | "lang" | "level" | "lowBandwidth"> & { id?: string };

export interface Queue {
  add(input: NewItem): Promise<Item>;
  list(): Promise<Item[]>; // oldest first
  update(id: string, patch: Partial<Item>): Promise<Item>;
  /** Items left in "sending" by a crash/close go back to "pending". */
  recoverStuck(): Promise<void>;
  clear(): Promise<void>;
}

/** crypto.randomUUID needs a secure context; phones on a LAN dev URL don't have one. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function openQueue(name = "snow-coach"): Promise<Queue> {
  const db: IDBPDatabase = await openDB(name, 1, {
    upgrade(d) {
      d.createObjectStore("items", { keyPath: "id" }).createIndex("createdAt", "createdAt");
    },
  });
  let lastTs = 0;
  const queue: Queue = {
    async add(input) {
      const id = input.id ?? newId();
      const existing = (await db.get("items", id)) as Item | undefined;
      if (existing) return existing; // same id = same question: enqueue is idempotent
      // strictly increasing so ordering is stable even within one millisecond
      const createdAt = (lastTs = Math.max(Date.now(), lastTs + 1));
      const item: Item = {
        id,
        question: input.question,
        lang: input.lang,
        level: input.level,
        lowBandwidth: input.lowBandwidth,
        createdAt,
        status: "pending",
        answer: "",
        attempts: 0,
        nextAttemptAt: 0,
      };
      await db.put("items", item);
      return item;
    },
    async list() {
      return (await db.getAllFromIndex("items", "createdAt")) as Item[];
    },
    async update(id, patch) {
      const tx = db.transaction("items", "readwrite");
      const cur = (await tx.store.get(id)) as Item | undefined;
      if (!cur) throw new Error(`no item ${id}`);
      const next = { ...cur, ...patch, id };
      await tx.store.put(next);
      await tx.done;
      return next;
    },
    async recoverStuck() {
      for (const it of await queue.list()) if (it.status === "sending") await queue.update(it.id, { status: "pending" });
    },
    async clear() {
      await db.clear("items");
    },
  };
  return queue;
}
