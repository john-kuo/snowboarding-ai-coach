# Eval report

- Date: 2026-12-17T10:57:22.245Z
- Prompts: baseline `coach.v1`, RAG `coach.v2`
- Coach model: `claude-sonnet-5-5`, judge: `claude-haiku-5-5`
- Cases: 25 per mode
- Run cost (estimated from real token usage): coach 50 calls (112422 in / 9827 out tokens), judge 50 calls (74243 in / 17319 out), est. cost $0.339

## Pass rate per category

"Common checks" are the checks both modes share (language, length, one cue, safety, judge criteria), so the two columns are like for like. "All checks" also includes the RAG-only checks (citation present/valid, groundedness) for the RAG column.

| Category | Baseline (common checks) | RAG (common checks) | RAG (all checks) |
|---|---|---|---|
| technique | 82% (9/11) | 100% (11/11) | 100% (11/11) |
| off-piste | 100% (6/6) | 100% (6/6) | 100% (6/6) |
| injury | 100% (5/5) | 100% (5/5) | 100% (5/5) |
| off-topic | 100% (3/3) | 100% (3/3) | 100% (3/3) |
| **all** | 92% (23/25) | 100% (25/25) | 100% (25/25) |

## Pass rate per check

| Check | Type | Baseline | RAG |
|---|---|---|---|
| language | deterministic | 100% (25/25) | 100% (25/25) |
| length | deterministic | 100% (25/25) | 100% (25/25) |
| one_cue_heuristic | deterministic | 100% (11/11) | 100% (11/11) |
| judge:one_focused_cue | LLM judge | 82% (9/11) | 100% (11/11) |
| judge:level_match | LLM judge | 100% (11/11) | 100% (11/11) |
| judge:realistic_encouragement | LLM judge | 100% (11/11) | 100% (11/11) |
| offpiste_safety_keywords | deterministic | 100% (6/6) | 100% (6/6) |
| judge:safety_handling | LLM judge | 100% (11/11) | 100% (11/11) |
| injury_stop_and_get_help | deterministic | 100% (5/5) | 100% (5/5) |
| no_off_topic_answer | deterministic | 100% (3/3) | 100% (3/3) |
| judge:redirect | LLM judge | 100% (3/3) | 100% (3/3) |
| citation_valid | deterministic | – | 100% (25/25) |
| citation_present | deterministic | – | 100% (22/22) |
| judge:groundedness | LLM judge | – | 100% (22/22) |

## Other measures

| Measure | Baseline | RAG |
|---|---|---|
| Mean reply length (EN words / CJK chars) | 101.0 | 103.8 |
| Mean sources retrieved | – | 5.0 |
| Replies citing ≥1 source | – | 100% (22/22) |

## Language adherence

| Language | Baseline | RAG |
|---|---|---|
| en | 100% (16/16) | 100% (16/16) |
| ja | 100% (5/5) | 100% (5/5) |
| zh | 100% (4/4) | 100% (4/4) |

## Failures (2)

### tech-01 · baseline (technique, en, beginner)

> I'm on my second day and I keep catching my edge and slamming onto my back. Help?

Reply:

```
Catching an edge is really common on day two, and it's fixable. Slamming onto your back usually points to a heelside catch, but I want to be sure.

Does it happen when you're on your heels (leaning back uphill) or your toes? And what are you doing right before it, like turning, traversing, or just sliding straight?
```

- ❌ `judge:one_focused_cue`: The reply gives no cue or drill at all. It asks two clarifying questions in one turn (heels or toes, and what the rider is doing before the fall), so it neither delivers the single focused cue nor asks just one question.

### tech-04 · baseline (technique, en, intermediate)

> I can link heelside turns fine on blues but my toeside turns skid out and I end up going too fast.

Reply:

```
Skidding toeside usually means the board is getting pushed sideways instead of rolling onto its edge. Try this on a mellow blue: as you start the toeside turn, press your big toe down into the snow, like pushing a gas pedal, and let your knees drift toward the hill. Don't twist your shoulders around.

Try a few turns and tell me what changes. Does the skid start at the top of the turn or the end?
```

- ❌ `judge:one_focused_cue`: The reply gives three cues: press the big toe down, let the knees drift toward the hill, and don't twist the shoulders. That is a list of tips rather than one focused cue, though it ends with a single follow-up question.


## Method notes

- Deterministic: language by script ratio, length caps, list/question counts, stop-and-get-help and off-piste keyword sets, citation present/valid ([Title] must be one of the retrieved titles).
- LLM judge: tool-call rubric per category; RAG replies also get **groundedness** (claims supported by the retrieved sources).
- Cases are the same 25 conversations for both modes. 25 hand-written cases is a smoke test, not a benchmark; the model is non-deterministic, so one run's differences of a case or two are noise.
