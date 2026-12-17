// $/1M tokens, from the cached pricing table (2026-11-03). Estimates only: check the Console for the real bill.
const PRICE = { coach: { in: 2, out: 10 }, judge: { in: 0.1, out: 0.5 } };
const tally = { coach: { in: 0, out: 0, calls: 0 }, judge: { in: 0, out: 0, calls: 0 } };

export function addUsage(who: "coach" | "judge", u: { input_tokens: number; output_tokens: number }) {
  tally[who].in += u.input_tokens;
  tally[who].out += u.output_tokens;
  tally[who].calls++;
}
export const costUsd = () =>
  (["coach", "judge"] as const).reduce((s, k) => s + (tally[k].in * PRICE[k].in + tally[k].out * PRICE[k].out) / 1e6, 0);
export const usageLine = () =>
  `coach ${tally.coach.calls} calls (${tally.coach.in} in / ${tally.coach.out} out tokens), judge ${tally.judge.calls} calls (${tally.judge.in} in / ${tally.judge.out} out), est. cost $${costUsd().toFixed(3)}`;
