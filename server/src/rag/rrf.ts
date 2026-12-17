export interface Ranked {
  id: number;
  score: number;
  ranks: Record<string, number>; // 1-based rank per ranker name
}

/**
 * Reciprocal Rank Fusion: score(d) = sum over rankers of 1 / (k + rank). Rank-based, so it needs no
 * score normalisation between cosine distance and ts_rank. k=60 is the standard default.
 */
export function rrf(lists: Record<string, number[]>, k = 60): Ranked[] {
  const acc = new Map<number, Ranked>();
  for (const [name, ids] of Object.entries(lists)) {
    ids.forEach((id, i) => {
      const r = acc.get(id) ?? { id, score: 0, ranks: {} };
      if (r.ranks[name] !== undefined) return; // ignore duplicates within one list
      r.ranks[name] = i + 1;
      r.score += 1 / (k + i + 1);
      acc.set(id, r);
    });
  }
  // ties: lower id first so output is deterministic
  return [...acc.values()].sort((a, b) => b.score - a.score || a.id - b.id);
}
