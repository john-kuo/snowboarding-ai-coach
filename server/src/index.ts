import { createApp } from "./app.js";
import { anthropicStreamer, PROMPT_VERSION } from "./coach.js";
import { openStore } from "./store.js";

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY missing. Copy .env.example to .env and set it.");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 3001);
const app = createApp({
  stream: anthropicStreamer(),
  store: openStore(process.env.DB_PATH ?? "./data/coach.sqlite"),
});
app.listen(port, () => console.log(`coach API on :${port} (prompt ${PROMPT_VERSION})`));
