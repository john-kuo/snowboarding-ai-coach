import type { Msg } from "../coach.js";

/** What the app needs from memory. The Postgres version is in store.ts; tests use a fake. */
export interface Memory {
  /** The memory block to put in the prompt, or undefined if the rider has none. */
  recall(riderId: string, query: string): Promise<string | undefined>;
  /** Remember the latest transcript of a session (cleared once summarized). */
  touch(riderId: string, sessionId: string, messages: Msg[]): Promise<void>;
  /** Summarize and extract facts now. */
  end(riderId: string, sessionId: string): Promise<void>;
  /** Delete everything held for this rider. */
  forget(riderId: string): Promise<void>;
}
