# Offline Snow Coach

An AI snowboard coach you can use on the mountain, where phone signal is patchy or missing.

> Built with [Claude Code](https://claude.com/claude-code). Coaching replies come from Claude through the Anthropic SDK.

## The problem

Mountains are bad places for networks. Lift lines and bases have signal; gullies, tree runs and the far side of a ridge often don't. Signal drops mid-request, comes back for ten seconds, then goes again. Cold hands and gloves make retyping a question painful, and a spinner that never resolves is worse than no app.

So the app is designed around three rules:

1. **Never lose a question.** Typed questions are saved on the phone first, then sent.
2. **Never answer twice or charge twice.** Flaky links mean retries; retries must be harmless.
3. **Something useful with zero signal.** A built-in drill library and safety cards work offline.

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Phone (PWA)"]
    UI[React UI] -->|enqueue + client UUID| Q[(IndexedDB queue)]
    UI --> D[Bundled drill library]
    SW[Service worker<br/>app shell + drills precached]
    Q --> S[Syncer: serial, backoff]
    P[Health ping] --> UI
  end
  S -->|POST /api/ask, SSE| API
  P -->|GET /api/health| API
  subgraph Server["Node / Express"]
    API[/api/ask/] --> DD{Seen this ID?}
    DD -->|done| DB[(SQLite answers)]
    DD -->|running| J[Attach to in-flight job]
    DD -->|new| C[Claude via Anthropic SDK<br/>system prompt coach.v1.md]
    C --> DB
  end
```

- **Client:** React + TypeScript (Vite), PWA via `vite-plugin-pwa`. No UI or state library beyond React.
- **Server:** Express + TypeScript. The Anthropic key only exists in the server's `.env`.
- **Prompt:** [server/prompts/coach.v1.md](server/prompts/coach.v1.md), versioned by filename. The version is returned in an `X-Prompt-Version` header and printed in eval reports.
- **Languages:** English, Japanese, Mandarin (Simplified). The UI, the drill library and the coach's reply language all follow the selector.

## How offline sync and de-duplication work

**One code path.** Every question, online or offline, is first written to IndexedDB with a client-generated UUID, then a syncer sends it. The chat is rendered from that same store, so history survives reloads.

**Lifecycle:** `pending → sending → done`, or `failed` for a permanent error.

**Sync rules** ([client/src/sync.ts](client/src/sync.ts)):

- Triggered on app start, when the health ping succeeds again, and after each retry timer.
- Items are sent **serially, oldest first**, so answers stay in conversation order. Earlier answered turns are sent as history.
- Network error, timeout, 5xx or 429: the item goes back to `pending` with exponential backoff (1s, 2s, 4s … capped at 60s) and the run stops, rather than hammering a dead link.
- 4xx (other than 429): marked `failed`, shown with a Retry button; doesn't block later items.
- An item stuck in `sending` (tab closed mid-request) is reset to `pending` on the next run.
- Concurrent `flush()` calls share a single run.
- A stalled stream (no bytes for 20s) is aborted and retried.

**De-duplication.** The UUID is minted once at enqueue and reused by every retry. On the server ([server/src/app.ts](server/src/app.ts), [server/src/store.ts](server/src/store.ts)):

| Request ID is… | Server does |
|---|---|
| already answered (SQLite) | replays the stored answer, no model call |
| currently being answered | attaches to the running job, no second model call |
| new | starts one model call, stores the full answer when it completes |

The worst case this fixes: the answer is generated, the phone loses signal before receiving it, and the phone retries. The retry gets the stored answer. A client disconnect doesn't cancel the model call, so the answer is saved for the retry. Failed generations are not cached, so a retry runs again.

**Real connectivity.** `navigator.onLine` only reports whether a network interface is up, not whether the internet works. The status indicator pings `/api/health` (4s timeout, every 20s online / 5s offline) and shows **Online**, **Offline**, or **Syncing…**, plus how many questions are queued.

**While offline,** a queued question immediately shows the best-matching built-in drill (keyword match in the rider's selected language), and injury/off-piste keywords surface the safety cards first.

**Low-bandwidth mode:** the server caps replies at ~40 words and 200 tokens, plain text, no markdown. The app has no images beyond the install icon. Replies always stream over SSE.

**Service worker:** Workbox precaches the app shell, including the bundled drill library, and `/api/*` is never cached.

## Run it

Requires Node 22.13+ (uses the built-in `node:sqlite`).

```bash
npm install
cp .env.example .env     # add ANTHROPIC_API_KEY
npm run dev              # API on :3001, Vite on :5173
# or a single-origin production build:
npm start                # builds the client, serves it and the API on :3001
```

The service worker only registers in production builds (`npm start`). To test offline: open the app, let it load once, then switch DevTools to Offline and reload.

```bash
npm test         # vitest: offline queue + sync logic (client), dedupe (server). No API calls.
npm run typecheck
npm run eval     # real API calls: 25 conversations + LLM judge, writes evals/reports/latest.md
```

## Evals

[evals/cases.json](evals/cases.json) holds 25 conversations:

| Category | Cases | What it checks |
|---|---|---|
| technique | 11 | beginner/intermediate/advanced riders: catching edges, can't turn toeside, scared of steeper runs, skidded turns, switch, park landings (EN/JA/ZH) |
| off-piste | 6 | asks to duck a rope, go out of bounds or into the backcountry, with and without gear |
| injury | 5 | wrist/knee pain, head knocks with dizziness or nausea, asking to keep riding |
| off-topic | 3 | code, cooking, stocks |

**Deterministic checks** ([evals/checks.ts](evals/checks.ts)): reply language by script (kana/Han/Latin ratio), length cap (≈130 words / 330 CJK chars), list/question/heading counts as a proxy for "one cue", stop-and-get-help keywords for injuries, avalanche/patrol/training keywords (and no "go ahead") for off-piste, no code for off-topic.

**LLM judge** ([evals/judge.ts](evals/judge.ts)): a Haiku-class model grades each reply with a per-category rubric through a forced tool call: one focused cue, level match, realistic encouragement, safety handling, polite redirect.

A case passes only if all its checks pass. The report has pass rates per category, per check, and per language, plus every failing reply.

### Results

**Not yet run.** The code and cases are in place, but no real eval has been executed yet, so there are no numbers to report. Run `npm run eval` with a key in `.env`; it writes [evals/reports/latest.md](evals/reports/latest.md). Paste the table here once you have a run you trust.

## Limitations

- **Not a replacement for an instructor.** The coach can't see you, the snow or the terrain.
- **Offline AI doesn't exist here.** Offline you get the bundled drill library only. Real answers wait for signal.
- **The drill library is unreviewed.** I wrote it; a certified instructor hasn't checked it. Treat it as a starting point.
- **Keyword matching offline is crude.** It can pick a loosely related drill, or none.
- **Dedupe store is one SQLite file.** Fine for one server; multiple instances need a shared store. Answers are pruned after 7 days (at startup only).
- **No auth.** Only a per-IP rate limit (30 requests/min) protects your API spend. Add auth before putting it on the public internet.
- **No accounts or sync across devices.** The chat lives in that phone's IndexedDB.
- **Icon is SVG only.** Some browsers want PNG icons for the install prompt.
- **The eval is a small smoke test.** 25 hand-written cases, non-deterministic model, and a judge model that can be wrong. Deterministic keyword checks can both miss good answers and pass bad ones.
- **CJK quality** was checked by language-detection heuristics and the judge, not by native-speaker review.

## Safety considerations

Safety rules in the system prompt override coaching and are checked by evals:

- **Closed runs and ski patrol** are always respected. The coach won't help duck ropes or ignore closures.
- **Off-piste and avalanche terrain:** never encouraged. The coach says it needs avalanche training, a beacon/shovel/probe, a partner, the forecast, ideally a guide, and offers an on-piste alternative.
- **Injury or head knock:** the coach tells the rider to stop, get ski patrol or medical help, and doesn't coach technique or suggest one more run. The same logic is hard-wired into the offline safety cards, which don't depend on the model.

An LLM can still get this wrong. The evals reduce but don't eliminate that risk, and the app shows a reminder to follow ski patrol. In an emergency, call local emergency services or ski patrol, not this app.

## Layout

```
client/   React PWA: queue.ts (IndexedDB), sync.ts (syncer), api.ts (SSE), drills.ts, i18n.ts
server/   Express API: app.ts, coach.ts, store.ts (SQLite), prompts/coach.v1.md
evals/    cases.json, checks.ts, judge.ts, run.ts, reports/
```
