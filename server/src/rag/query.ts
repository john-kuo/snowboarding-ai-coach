import type { Msg } from "../coach.js";

/** Retrieval query: the last two user turns, so a short follow-up ("ok tried it") keeps its topic words. */
export const retrievalQuery = (messages: Msg[]) =>
  messages.filter((m) => m.role === "user").slice(-2).map((m) => m.content).join("\n");
