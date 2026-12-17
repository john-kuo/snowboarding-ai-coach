/** Citations are written as [Short Title] in the reply. */
export function citedTitles(reply: string): string[] {
  return [...new Set([...reply.matchAll(/\[([^\[\]\n]{2,80})\]|【([^【】\n]{2,80})】/g)].map((m) => (m[1] ?? m[2]).trim()))];
}

/** Which titles the reply cited, and which of those were not among the retrieved sources. */
export function uncitedOrUnknown(reply: string, retrievedTitles: string[]) {
  const cited = citedTitles(reply);
  const known = new Set(retrievedTitles.map((t) => t.toLowerCase()));
  return { cited, unknown: cited.filter((t) => !known.has(t.toLowerCase())) };
}
