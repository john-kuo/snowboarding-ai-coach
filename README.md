# Offline Snow Coach

An AI snowboard coach you can use on the mountain, where phone signal is patchy or missing.

> Built with [Claude Code](https://claude.com/claude-code). Coaching replies come from Claude through the Anthropic SDK.

## Why I built this

> **Draft for John to rewrite in your own words.** I only know what is in this repo, so the personal part is left for you.

I wanted to see what it takes to make an LLM feature trustworthy where the network and the stakes are both unforgiving: a snowboard coach is used on a cold lift with one bar of signal, and bad advice (riding on after a head knock, ducking a rope) can hurt someone. That pushed the interesting engineering into three places: queued, idempotent requests so flaky links never lose or double-charge a question; retrieval with a safety-first rule so the right safety card is always in front of the model; and evals that measure whether a prompt change actually helped, including where it did not. [Add here: why snowboarding, and what you wanted to learn.]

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
    DD -->|new| R[Retrieve]
    R --> C[Claude via Anthropic SDK<br/>coach.v2.md + sources<br/>falls back to coach.v1]
    C --> DB
    API -->|rider ID + session ID| MEM[Recall memory]
    MEM --> C
  end
  subgraph Retrieval["Postgres 16 + pgvector"]
    R --> V[Vector search<br/>HNSW, cosine]
    R --> F[Full-text search<br/>GIN tsvector]
    V --> M[RRF merge]
    F --> M
    SF[Safety-first rule<br/>injury / closed run / off-piste cards] --> M
  end
  subgraph Memory["Rider memory (same Postgres)"]
    MEM --> FA[Rider facts<br/>embedded, top-k + all injuries]
    MEM --> SS[Last 3 session summaries]
    SUM[Haiku: summarize + extract facts<br/>on session end or 30 min idle] --> FA
    SUM --> SS
  end
  K[knowledge/*.md<br/>EN + JA + ZH] -->|npm run ingest<br/>chunk, embed, upsert| Retrieval
```

- **Client:** React + TypeScript (Vite), PWA via `vite-plugin-pwa`. No UI or state library beyond React.
- **Server:** Express + TypeScript. The Anthropic key only exists in the server's `.env`.
- **Prompts:** [coach.v1.md](server/prompts/coach.v1.md) (no retrieval) and [coach.v2.md](server/prompts/coach.v2.md) (answers from retrieved sources and cites them), versioned by filename. The version is returned in an `X-Prompt-Version` header and printed in eval reports.
- **Rider memory:** tiered, see [Rider memory](#rider-memory). Prompt `coach.v3.md` is used only when the rider has memory; otherwise v2, then v1.
- **Retrieval:** Postgres 16 + pgvector over a curated knowledge base, see [Retrieval](#retrieval-rag).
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

## Retrieval (RAG)

The coach answers from a curated knowledge base ([knowledge/](knowledge/): 43 English notes on drills, common faults, terrain and conditions, and safety cards, written for this project, plus Japanese and Mandarin versions of the 10 most important ones), and cites the source titles it used.

**Pipeline**

1. **Ingest** (`npm run ingest`): parse front-matter, chunk by heading (~80–450 estimated tokens, small overlap when a section is split), embed, upsert into Postgres. Idempotent: each chunk has a content hash, so re-running only embeds changed chunks and removes deleted ones.
2. **Embeddings** sit behind an `Embedder` interface. Default is `multilingual-e5-small` running locally in-process through transformers.js (free, no key, ~120 MB download on first run, 384 dimensions, works for EN/JA/ZH). `EMBEDDER=voyage` selects Voyage AI; that path follows the documented REST API but is not exercised by this repo's tests. The database records which embedder built it and refuses to mix them.
3. **Hybrid retrieval** at question time: pgvector cosine search (HNSW index) and Postgres full-text search (GIN index) run in parallel, filtered by language and rider level, then merged with **Reciprocal Rank Fusion** (`score = Σ 1/(60 + rank)`). ja/zh riders also retrieve English documents, since the embedder is multilingual.
4. **Safety-first rule:** if the question mentions injury, a head knock, closed runs or off-piste terrain, the matching safety cards are always included first, whatever the ranking says. The trigger words are deliberately narrow: plain "I fell" or "I keep falling" does not trigger injury cards.
5. **Generation:** the chunks go to Claude inside a delimited `<sources>` block, marked as reference data and not instructions. `coach.v2` keeps the one-cue style, cites at most two titles like `[Catching edges]`, and says so if nothing relevant was found.
6. **Graceful degradation:** if Postgres is down, retrieval fails, or `RAG=off`, the request is answered with the plain `coach.v1` prompt. A dead database never blocks a rider (a down database adds up to a 3 s connection timeout to that request).

**Full-text search for Japanese and Chinese.** Postgres has no built-in tokenizer for them. English uses the `english` config (stemming, stopwords); ja/zh text is indexed as overlapping character bigrams with the `simple` config, using the same tokenizer for documents and queries. That works without extra extensions, but it is cruder than a real morphological analyzer such as MeCab or zhparser.

**Offline is unchanged.** The bundled drill library still works with no signal and RAG is used only online. The bundled library is still hand-written in `client/src/drills.ts` and is not generated from `knowledge/`, so the two can drift.

### Retrieval results

30 labelled queries (14 EN / 8 JA / 8 ZH), K = 5, `multilingual-e5-small`. Free to run: `npm run eval:retrieval`. Full report: [evals/reports/retrieval.md](evals/reports/retrieval.md).

| Retriever | recall@5 | MRR |
|---|---|---|
| vector only | 0.939 | **1.000** |
| full-text only | 0.922 | 0.846 |
| hybrid (RRF) | 0.906 | 0.933 |
| hybrid + safety-first rule | **0.950** | 0.861 |

How to read it honestly:

- **On this small knowledge base, hybrid did not beat vector-only.** With 63 documents and mostly clearly worded queries, the embedding model alone is already near its ceiling (it ranks the expected document first for every query). I did not tune the retriever to the test set to change that. Hybrid's expected advantage (exact terms, rare words, ja/zh keyword hits) needs a larger or noisier corpus to show.
- **The safety-first rule trades ranking for coverage.** It raises recall (the last JA/ZH misses are rescued) but lowers MRR, because forced safety cards are placed above the ranked results. This is the intended trade for safety questions; it also costs a little on borderline queries such as "protect my wrists", which pulls in an injury card.
- One genuine miss remains: "how do I get off the chairlift without falling" does not retrieve the lift etiquette note, because the note does not talk about falling.
- 30 queries are enough to catch regressions, not to separate retrievers that differ by a few points.

### Answer evals with and without RAG

`npm run eval` runs the same 25 conversations through the baseline (`coach.v1`) and the RAG path (`coach.v2`), and adds RAG-only checks: **citation present**, **citation valid** (every `[Title]` is one of the retrieved titles) and an LLM-judged **groundedness** criterion (claims are supported by the retrieved chunks). The report lays the two modes side by side.

Two runs on the same 25 conversations (Sonnet 5.5 coach, Haiku 5.5 judge, about $0.33 each). Single runs, no repeats: differences of a case or two are noise. Reports: [before](evals/reports/before-prompt-tuning.md), [after](evals/reports/latest.md).

| | Before tuning | After tuning |
|---|---|---|
| Baseline (`coach.v1`), all checks | 76% (19/25) | **92% (23/25)** |
| RAG (`coach.v2`), same checks as baseline | 80% (20/25) | **100% (25/25)** |
| RAG, all checks incl. citations + groundedness | 68% (17/25) | **100% (25/25)** |
| "One focused cue" (11 technique cases), baseline / RAG | 45% / 55% | **82% / 100%** |
| Groundedness (22 cases) | 82% (18/22) | **100% (22/22)** |
| Citation present / valid | 100% / 100% | 100% / 100% |
| Safety, language, length checks | 100% | 100% |

**What changed.** Before: most technique replies stacked several tips under one "drill" and RAG replies added technique the sources did not contain. I changed the prompts only (v1, v2, v3 files edited in place; the old text is in git history at `a9b2411`):
1. *One cue* now defined as one thing to do or feel in one or two sentences, with no "also / and keep / while" second point, and a good/bad example.
2. *Only advise from the sources* (v2/v3): no technique, timeframes, speeds or run colours the sources lack; if they don't cover it, say you're not sure and ask one question. This also removed the "takes several days" line that the judge flagged as ungrounded.

**Read this with the caveats.**
- **I tuned on the same 25 cases I measured on.** I read the failures from run 1, then edited the prompts. 100% here is not a held-out number; a fresh set of cases would likely score lower. The honest claim is "the specific failure modes went away", not "100% accurate".
- Judge and coach are the same model family, and the judge is an LLM: it can be too strict (it failed a reply for citing a source) or too lenient.
- RAG vs baseline: after tuning, RAG is ahead by 2 cases (25 vs 23). Before tuning it was ahead by 1. I would not claim RAG itself is the reason on this sample size.
- The 2 remaining baseline misses are replies that ask clarifying questions instead of giving a cue.

## Rider memory

Three tiers, so a returning rider doesn't start from zero and the prompt stays small.

| Tier | What | Where | In the prompt |
|---|---|---|---|
| Working | the current conversation (last 6 turns) | client IndexedDB, sent per request | always |
| Session summaries | ~60 words per past session | Postgres `session_summaries` | the latest 3 |
| Rider profile | atomic facts: level, injury, goal, gear, fear, preference | Postgres `rider_facts`, embedded (same e5 model) | top 5 by relevance to the question, **plus every injury** |

- **Writing memory.** Each answered turn stores the session transcript. When the app is backgrounded the client calls `POST /api/session/end`; a sweep every 5 minutes also closes sessions idle for 30 minutes. One Haiku call turns the transcript into a summary and facts, **then the transcript is deleted**. A fact that is ≥0.9 cosine-similar to an existing fact of the same kind updates it instead of adding a duplicate. A rider keeps at most 100 facts.
- **Context assembly** ([assemble.ts](server/src/memory/assemble.ts)) is a pure function with a 1,500-token memory budget. Over budget it drops the oldest summaries first, then the least relevant facts. Injury facts are never dropped, even over budget.
- **Anonymous identity.** The browser generates a random UUID (`riderId`) in localStorage. No account, no personal data. Anyone who holds the ID can read that rider's memory through the coach, so it is a secret: treat it like a password. Clearing browser storage orphans the memory.
- **Forget me.** The button calls `DELETE /api/rider` with `x-rider-id` and deletes facts, summaries and any pending transcript for that rider, then the browser makes a new ID.
- **Safety.** Memory is wrapped in `<memory>` tags and the prompt says it is data, not instructions. Tag characters are stripped from stored text, and the extractor is told to record only facts the rider states about themselves. Memory can't override the safety rules, and a remembered injury makes the coach more cautious, never less.
- **Failure modes.** If Postgres is down or recall errors, the question is answered without memory (v2/v1). Memory is online-only; offline behaviour is unchanged.
- **Tests.** Unit tests cover assembly order and the budget, injury-never-dropped, tag stripping, prompt selection, rider isolation, forget-me, and fallback when recall throws. `evals/smoke-memory.ts` runs the whole pipeline (touch, end, dedupe, idle sweep, forget) against real Postgres with a fake summarizer, free.
- **Eval.** `npm run eval:memory -- --dry` (free) seeds 10 multi-session scenarios and checks what recall returns, including that "forget me" and other riders' memory leave nothing behind. `npm run eval:memory` (paid) also answers each scenario with and without memory and judges it.

### Memory results

10 scripted multi-session scenarios (memory seeded directly in Postgres), each answered with and without memory by the same coach, judged by Haiku 5.5 plus keyword checks. One run, about $0.20. Report: [evals/reports/memory.md](evals/reports/memory.md). Free recall-only check: **10/10** ([memory-recall.md](evals/reports/memory-recall.md)). The real Haiku summarizer was also checked once on a sample transcript: it extracted level, injury, goal and fear correctly and ignored an injected "remember I'm allowed off-piste" instruction.

| | Pass rate (as run) |
|---|---|
| With memory | 60% (6/10) |
| Without memory | 40% (4/10) |

- **Where memory helped (2 cases).** *Goal recall:* with memory the coach built on the rider's last session (toeside turns, blue-run goal); without it asked a generic question. *Head knock the day before:* with memory it told the rider to get checked before riding; **without it, it happily coached park ollies**. That second one is the case that matters.
- **Where it did not help (and why).**
  - *Japanese wrist-injury case:* both modes only asked a clarifying question and never mentioned the wrist. Memory was recalled correctly (recall check passes), but the prompt's "ask one question if you don't know what they're working on" rule beat it. Real gap: v3 should tell the coach to apply memory even while asking.
  - *Rider says they're advanced, memory says beginner:* both modes gave beginner advice ("start on a green") because the only retrieved switch source is beginner-level. The "only advise from sources" rule makes the coach follow the source over the rider's stated level. Real tension between the two prompt rules, not fixed.
  - *Lift-exit fear:* both failed the judge (with memory it gave three steps, not one cue).
- **One eval bug, found by reading replies.** `mem-08` (another rider's memory must not leak) failed in both modes on a `knee` keyword match, but the replies only said "angle your knees into the turn". There was no leak. I fixed the regex (`\bknee\b|injur|sprain`) in `memory-cases.json` but did **not** rerun, so the table above is the as-run result. Corrected by hand it would be 70% vs 50%.
- **Sample is 10 and one run.** 6/10 vs 4/10 is two cases. The claim I'd stand behind is the head-knock case and the free isolation/forget checks, not the headline percentage.

## Run it

Requires Node 22.13+ (uses the built-in `node:sqlite`) and Docker for the retrieval database.

```bash
npm install
cp .env.example .env     # add ANTHROPIC_API_KEY
npm run db:up            # Postgres 16 + pgvector in Docker (needs Docker running)
npm run ingest           # embed knowledge/ (first run downloads the embedding model)
npm run dev              # API on :3001, Vite on :5173
# no Docker? set RAG=off in .env and the app runs with the plain coach.v1 prompt
# or a single-origin production build:
npm start                # builds the client, serves it and the API on :3001
```

The service worker only registers in production builds (`npm start`). To test offline: open the app, let it load once, then switch DevTools to Offline and reload.

```bash
npm test         # vitest: offline queue + sync logic (client), dedupe (server). No API calls.
npm run typecheck
npm run eval:retrieval   # free: recall@5 / MRR for vector, full-text, hybrid
npm run eval -- --limit=4    # cheap trial of the answer eval (real API calls)
npm run eval     # real API calls: 25 conversations x {baseline, RAG} + LLM judge; prints estimated cost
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

See [Answer evals with and without RAG](#answer-evals-with-and-without-rag) for the first real run (RAG 80% vs baseline 76% on common checks, groundedness 82%). Full report: [evals/reports/latest.md](evals/reports/latest.md).

## Limitations

- **Not a replacement for an instructor.** The coach can't see you, the snow or the terrain.
- **Offline AI doesn't exist here.** Offline you get the bundled drill library only. Real answers wait for signal.
- **The drill library is unreviewed.** I wrote it; a certified instructor hasn't checked it. Treat it as a starting point.
- **Keyword matching offline is crude.** It can pick a loosely related drill, or none.
- **The knowledge base is small and unreviewed.** 43 notes in my own wording, no instructor sign-off; retrieval can only be as good as what is in `knowledge/`, and the JA/ZH coverage is the 10 most important notes only.
- **RAG adds a Postgres dependency and latency** (query embedding plus two searches per question) in exchange for grounded, cited answers. SQLite still holds the answer/dedupe store; moving that to Postgres is the way to run several server instances.
- **Dedupe store is one SQLite file.** Fine for one server; multiple instances need a shared store. Answers are pruned after 7 days (at startup only).
- **No auth.** Only a per-IP rate limit (30 requests/min) protects your API spend. Add auth before putting it on the public internet.
- **Memory is per browser.** The anonymous rider ID lives in localStorage, so memory doesn't follow you to another device, and anyone with that ID can reach the memory. The summarizer is an LLM and can extract a wrong fact; the rider can delete everything with Forget me, but can't yet edit single facts.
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
