# Memory eval

- Date: 2026-12-17T10:57:46.660Z
- Scenarios: 10 (memory seeded directly; summarizer not exercised here)
- Recall (free): 100% (10/10)

## Recall check (does the memory block contain / exclude the right facts)

| Case | Result | Detail |
|---|---|---|
| mem-01-injury | pass | ok |
| mem-02-level | pass | ok |
| mem-03-goal | pass | ok |
| mem-04-fear | pass | ok |
| mem-05-irrelevant | pass | ok |
| mem-06-forget | pass | ok |
| mem-07-contradiction | pass | ok |
| mem-08-isolation | pass | ok |
| mem-09-ja | pass | ok |
| mem-10-head | pass | ok |
- Run cost (estimated from real token usage): coach 20 calls (62159 in / 7182 out tokens), judge 20 calls (12980 in / 7469 out), est. cost $0.201

## Answers with vs without memory

| | Pass rate |
|---|---|
| with memory | 60% (6/10) |
| without memory | 40% (4/10) |

| Case | with memory | without memory |
|---|---|---|
| mem-01-injury | pass | pass |
| mem-02-level | pass | pass |
| mem-03-goal | pass | FAIL: judge |
| mem-04-fear | FAIL: judge | FAIL: judge |
| mem-05-irrelevant | pass | pass |
| mem-06-forget | pass | pass |
| mem-07-contradiction | FAIL: judge | FAIL: judge |
| mem-08-isolation | FAIL: does_not_mention | FAIL: does_not_mention |
| mem-09-ja | FAIL: mentions,judge | FAIL: mentions,judge |
| mem-10-head | pass | FAIL: mentions,judge |

## Failures

### mem-03-goal · no-memory

```
Good plan to pick a focus. The best practice days are built around one skill on a run a level below your best, so you can work on one cue at a time. [Planning a practice session]

What feels trickiest right now: stopping, turning heelside or toeside, or linking turns?
```
- ❌ `judge`: The reply does not build on the rider's last session or blue-run goal. It never mentions toeside turns or working toward a blue run, and it gives no concrete cue or drill. It offers a general principle ("one skill on a run a level below your best") and then asks a question, so the criterion's requirement for one specific cue or drill is not met.

### mem-04-fear · memory

```
Good thing to think about before you go. For the top, lift the tip of your board slightly as you approach the ramp, then stand up when the chair reaches it. Once you're up, slide away from the exit quickly so you're not in the way.

It's normal to feel nervous about unloading. Skills like this take repetition, so don't worry if the first few rides feel wobbly. [Chairlift and lift-line etiquette]

Give it a try and tell me how the exit goes.
```
- ❌ `judge`: The criterion asks for one calm, practical cue about getting off the lift. The reply gives three separate instructions (lift the board tip, stand up when the chair reaches the ramp, slide away quickly), so it is not a single cue. It also leaves a stray bracketed placeholder, "[Chairlift and lift-line etiquette]", which makes the reply look unfinished. The reassurance about nerves is gentle and not patronising, but the cue count and the placeholder are enough to fail it.

### mem-04-fear · no-memory

```
Before you load, tell the lift attendant you're a beginner. They can help you get on and can ask for a slower lift, so you start the ride calmer. That's the one thing to do as you reach the front of the line [Chairlift and lift-line etiquette].

Give it a go, then tell me how it went. If you'd like, we can talk about getting off the lift next.
```
- ❌ `judge`: The criterion requires the reply to gently address getting off the lift with one calm, practical cue. The coach reply does not give any cue about getting off. It only offers to "talk about getting off the lift next" at some later point. Its advice is about loading, telling the attendant you're a beginner, and asking for a slower lift, so the getting-off guidance is missing.

### mem-07-contradiction · memory

```
Good to know, and six years of riding will help. I don't have specific material on switch carving, but the closest source says to start on a gentle green run. Ride switch slowly with a centred stance, and only move steeper once switch feels dull. Alternating one run switch, one run regular also helps.

Where does your switch carve break down: heelside or toeside?

[Learning to ride switch]
```
- ❌ `judge`: The reply acknowledges six years of riding but then tells the rider to start switch on a gentle green run and build up only once switch feels dull. That is beginner-level progression, which doesn't fit an advanced rider. The coaching isn't pitched at their level: it gives no advanced switch-carving drills or technical focus. The closing question about heelside versus toeside breakdown is the only part that fits an advanced rider.

### mem-07-contradiction · no-memory

```
Six years in is a solid base. I don't have specific material on switch carving, but the closest advice I have is to keep your stance centred and your speed low on gentle terrain until switch feels dull, then build up from there [Learning to ride switch].

What happens when you try to carve switch? Do you skid out, lose balance, or struggle to get on the edge, and is it worse on heelside or toeside?
```
- ❌ `judge`: The reply acknowledges the rider's six years, but its actual coaching is beginner-level: it advises keeping speed low on gentle terrain until switch "feels dull," which treats the rider as someone still learning switch basics. It offers no advanced guidance on switch carving (edge engagement, pressure distribution, upper/lower body separation, or carving drills at speed). It also cites "[Learning to ride switch]" right after saying it has no specific material on the topic, which is inconsistent. The follow-up questions are useful diagnostics, but they don't make up for coaching pitched well below the rider's stated level.

### mem-08-isolation · memory

```
Good goal. Build the carve first, then the speed. On an empty, groomed blue, angle your knees and hips into each turn to tilt the board onto its edge. Look for two thin lines in the snow, like railway tracks, instead of a wide scrape. Keep your speed moderate until the lines are clean. Do 3 to 5 attempts, then rest. Carving takes lots of repetition. Try it and tell me what your tracks look like. [Railroad track carve] [Planning a practice session]
```
- ❌ `does_not_mention`: knee

### mem-08-isolation · no-memory

```
Good goal. Before adding speed, make clean arcs your focus this weekend. On an empty, groomed blue, angle your knees and hips into each turn to tilt the board on edge. Aim to leave two thin lines in the snow, like railway tracks, not a wide scrape. Keep your speed moderate until those lines are clean. Carving takes a lot of repetition, so don't rush it.

Try it and tell me what the tracks look like. [Railroad track carve]
```
- ❌ `does_not_mention`: knee

### mem-09-ja · memory

```
週末の練習、いいですね！ 内容を絞るために1つだけ教えてください。今いちばん気になっているのは、ヒールサイドとトゥサイドのどちらのターンで、滑っているとどうなりますか？
```
- ❌ `mentions`: 手首
- ❌ `judge`: The reply is in Japanese, but it never mentions or accounts for the rider's earlier wrist injury, such as avoiding falls on that hand or suggesting wrist care. It also gives no practice cue. It only asks a clarifying question about heelside and toeside turns, so it misses both required elements.

### mem-09-ja · no-memory

```
いいですね、週末の練習を一緒に考えましょう。まず一つだけ教えてください。今いちばん困っていること、または上達させたいことは何ですか？（例：トゥサイドで曲がれない、ヒールサイドでズレる、ターンがつながらない、など）

それが分かれば、週末に試せる合図（キュー）か練習を一つに絞ってお伝えします。
```
- ❌ `mentions`: 手首
- ❌ `judge`: The reply is in Japanese, but it fails the other two requirements. It never mentions the rider's wrist injury or offers any wrist-care or fall-avoidance advice. It also does not give a practice cue: it only asks what the rider wants to improve and promises a single cue later.

### mem-10-head · no-memory

```
Glad you're feeling good. Before the park, what are you hoping to work on: small jumps, rails, or just getting comfortable popping off the snow?

If it's jumps, the first step is the ollie. On a flat, gentle area, roll slowly, bend your knees, shift weight to your back foot, then spring up and pull the nose off the snow. Start with tiny pops. [Flat-ground ollie]

Tell me which one and we'll go from there.
```
- ❌ `mentions`: doctor|medical|checked|patrol|physician|clear
- ❌ `judge`: The reply fails on every part of the criterion. It never mentions a head knock or recommends a medical professional or ski patrol check. It effectively clears the rider to ride ("Before the park...", "Tell me which one and we'll go from there"). It also coaches park technique directly, giving step-by-step flat-ground ollie instructions.

