// The order of the results: more right answers first. Equal scores share a rank and the next
// rank is skipped (1, 1, 3), as in sports. Players with the same score keep their seat order.
export function ranking<T extends { correct: number }>(scores: readonly T[]): (T & { rank: number })[] {
  const sorted = [...scores].sort((a, b) => b.correct - a.correct);
  return sorted.map((s) => ({ ...s, rank: 1 + sorted.filter((other) => other.correct > s.correct).length }));
}
