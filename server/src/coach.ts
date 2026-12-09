import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

export const PROMPT_VERSION = "coach.v1";
const base = readFileSync(
  fileURLToPath(new URL(`../prompts/${PROMPT_VERSION}.md`, import.meta.url)),
  "utf8",
);

export const LANGS = ["en", "ja", "zh"] as const;
export type Lang = (typeof LANGS)[number];
export const LEVELS = ["unknown", "beginner", "intermediate", "advanced"] as const;
export type Level = (typeof LEVELS)[number];
export interface Msg {
  role: "user" | "assistant";
  content: string;
}
export interface AskParams {
  lang: Lang;
  level: Level;
  lowBandwidth: boolean;
  messages: Msg[];
}
/** Anything that turns params into a stream of text chunks. Tests/evals can swap it. */
export type Streamer = (p: AskParams) => AsyncIterable<string>;

const LANG_NAME: Record<Lang, string> = {
  en: "English",
  ja: "Japanese (日本語)",
  zh: "Mandarin Chinese, Simplified characters (简体中文)",
};

export function buildSystem(p: Pick<AskParams, "lang" | "level" | "lowBandwidth">): string {
  const parts = [base, `## Reply language\n\n${LANG_NAME[p.lang]}`];
  parts.push(
    p.level === "unknown"
      ? "## Rider level\n\nNot specified. Infer it from the conversation, or ask."
      : `## Rider level\n\nThe rider says they are: ${p.level}.`,
  );
  if (p.lowBandwidth)
    parts.push(
      "## Low-bandwidth mode\n\nThe rider has a poor connection. Reply in at most 40 words, plain text, no markdown, no links or images. Safety rules still apply in full.",
    );
  return parts.join("\n\n");
}

export const maxTokens = (lowBandwidth: boolean) => (lowBandwidth ? 200 : 600);

export function anthropicStreamer(
  client = new Anthropic(),
  model = process.env.COACH_MODEL ?? "claude-sonnet-5-5",
): Streamer {
  return async function* (p) {
    const stream = client.messages.stream({
      model,
      max_tokens: maxTokens(p.lowBandwidth),
      system: buildSystem(p),
      messages: p.messages,
    });
    for await (const ev of stream) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield ev.delta.text;
    }
  };
}

const MAX_MSGS = 13;
const MAX_CHARS = 2000;

/** Validate untrusted request body. Returns params or an error string. */
export function parseAsk(body: unknown): { id: string; params: AskParams } | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "body must be an object";
  if (typeof b.id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(b.id)) return "bad id";
  if (!LANGS.includes(b.lang as Lang)) return "bad lang";
  const level = (b.level ?? "unknown") as Level;
  if (!LEVELS.includes(level)) return "bad level";
  const m = b.messages;
  if (!Array.isArray(m) || m.length === 0 || m.length > MAX_MSGS) return "bad messages";
  for (const [i, x] of m.entries()) {
    if (!x || (x.role !== "user" && x.role !== "assistant")) return "bad role";
    if (typeof x.content !== "string" || !x.content.trim() || x.content.length > MAX_CHARS)
      return "bad content";
    if (x.role !== (i % 2 === 0 ? "user" : "assistant")) return "roles must alternate from user";
  }
  if (m.at(-1).role !== "user") return "last message must be from user";
  return {
    id: b.id,
    params: {
      lang: b.lang as Lang,
      level,
      lowBandwidth: b.lowBandwidth === true,
      messages: m.map((x) => ({ role: x.role, content: x.content })),
    },
  };
}
