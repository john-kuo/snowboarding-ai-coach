import type { Item, Queue } from "./queue";

export interface Msg {
  role: "user" | "assistant";
  content: string;
}

/** Server said "this request is wrong" (4xx). Retrying can't help. */
export class PermanentError extends Error {}

export type Send = (item: Item, history: Msg[], onDelta: (text: string) => void) => Promise<string>;

export interface SyncDeps {
  queue: Queue;
  send: Send;
  now?: () => number;
  onChange?: () => void;
  onDelta?: (id: string, text: string) => void;
}

const MAX_TURNS = 6;

export const backoffMs = (attempts: number) => Math.min(1000 * 2 ** attempts, 60_000);

/** Previous answered questions, oldest first, as alternating user/assistant messages. */
export function buildHistory(all: Item[], item: Item): Msg[] {
  return all
    .filter((x) => x.status === "done" && x.createdAt < item.createdAt)
    .slice(-MAX_TURNS)
    .flatMap<Msg>((x) => [
      { role: "user", content: x.question },
      { role: "assistant", content: x.answer },
    ]);
}

export interface FlushResult {
  sent: number;
  /** Set when a retryable failure stopped the flush: earliest time worth trying again. */
  retryAt?: number;
}

/**
 * Sends pending items serially, oldest first, so answers keep conversation order.
 * A retryable failure (network/5xx) stops the run: the link is probably down, don't hammer it.
 * Concurrent calls share one run.
 */
export function createSyncer(deps: SyncDeps) {
  const { queue, send, now = Date.now, onChange, onDelta } = deps;
  let running: Promise<FlushResult> | undefined;

  async function run(): Promise<FlushResult> {
    await queue.recoverStuck();
    let sent = 0;
    for (;;) {
      const all = await queue.list();
      const next = all.find((i) => i.status === "pending");
      if (!next) return { sent };
      if (next.nextAttemptAt > now()) return { sent, retryAt: next.nextAttemptAt };

      await queue.update(next.id, { status: "sending" });
      onChange?.();
      try {
        const answer = await send(next, buildHistory(all, next), (t) => onDelta?.(next.id, t));
        await queue.update(next.id, { status: "done", answer, error: undefined });
        sent++;
        onChange?.();
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (e instanceof PermanentError) {
          await queue.update(next.id, { status: "failed", error: message });
          onChange?.();
          continue; // doesn't say anything about the network; carry on with the next one
        }
        const attempts = next.attempts + 1;
        const nextAttemptAt = now() + backoffMs(attempts);
        await queue.update(next.id, { status: "pending", attempts, nextAttemptAt, error: message });
        onChange?.();
        return { sent, retryAt: nextAttemptAt };
      }
    }
  }

  return {
    flush(): Promise<FlushResult> {
      running ??= run().finally(() => (running = undefined));
      return running;
    },
    /** User tapped retry on a failed item: reset it (same id) so the next flush sends it. */
    async retry(id: string) {
      await queue.update(id, { status: "pending", attempts: 0, nextAttemptAt: 0, error: undefined });
      onChange?.();
    },
  };
}
