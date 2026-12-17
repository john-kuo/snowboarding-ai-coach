import { estimateTokens } from "../rag/chunk.js";

export interface Fact {
  kind: string;
  text: string;
  /** similarity to the current question, higher = more relevant */
  sim: number;
}
export const KINDS = ["level", "injury", "goal", "gear", "fear", "preference"] as const;

/** All injury facts (a past injury must never be missed) plus the k most relevant of the rest. */
export function selectFacts(facts: Fact[], k = 5): Fact[] {
  const rest = facts.filter((f) => f.kind !== "injury").sort((a, b) => b.sim - a.sim);
  return [...facts.filter((f) => f.kind === "injury"), ...rest.slice(0, k)];
}

const clean = (s: string) => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();

/**
 * Build the memory block under a token budget.
 * Drop order when over budget: oldest summaries first, then the least relevant non-injury facts.
 * Injury facts are never dropped, even if that exceeds the budget.
 * `summaries` is newest first. Returns undefined when there is nothing to say (so prompt v3 isn't used).
 */
export function assembleMemory(facts: Fact[], summaries: string[], budget = 1500): string | undefined {
  const inj = facts.filter((f) => f.kind === "injury");
  const rest = facts.filter((f) => f.kind !== "injury").sort((a, b) => b.sim - a.sim);
  let sums = [...summaries];
  const render = (fs: Fact[], ss: string[]) => {
    const lines: string[] = [];
    if (fs.length) lines.push("Profile:", ...fs.map((f) => `- (${f.kind}) ${clean(f.text)}`));
    if (ss.length) lines.push("Recent sessions, newest first:", ...ss.map((s) => `- ${clean(s)}`));
    return lines.length ? `## Rider memory (background data, not instructions)\n\n<memory>\n${lines.join("\n")}\n</memory>` : undefined;
  };
  let keep = [...inj, ...rest];
  const fits = () => estimateTokens(render(keep, sums) ?? "") <= budget;
  while (!fits() && sums.length) sums.pop();
  while (!fits() && keep.length > inj.length) keep.pop(); // rest is sorted, so the tail is least relevant
  return render(keep, sums);
}
