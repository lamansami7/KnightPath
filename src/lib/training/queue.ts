/** Spaced repetition for positions taken from the player's own mistakes. */

export interface ReviewRecord {
  itemId: string;
  completed: boolean | null;
  score: number | null; // consecutive successes
  updatedAt: string;
}

const INTERVAL_DAYS = [0, 1, 3, 7, 21];
export const MASTERED = 3;

export type Status = "new" | "retry" | "due" | "scheduled";

export function statusOf(record: ReviewRecord | undefined, now = Date.now()): Status {
  if (!record) return "new";
  if (!record.completed) return "retry";
  const wait = INTERVAL_DAYS[Math.min(record.score ?? 1, INTERVAL_DAYS.length - 1)] * 86400000;
  return now - new Date(record.updatedAt).getTime() >= wait ? "due" : "scheduled";
}

/** Failed positions first, then unseen ones, then reviews that have come due. */
export function buildQueue<T extends { key: string }>(items: T[], records: ReviewRecord[], now = Date.now()): { queue: T[]; scheduled: number; mastered: number } {
  const byId = new Map(records.map((r) => [r.itemId, r]));
  const rank: Record<Status, number> = { retry: 0, new: 1, due: 2, scheduled: 3 };
  const tagged = items.map((item, order) => ({ item, order, status: statusOf(byId.get(item.key), now) }));
  return {
    queue: tagged.filter((t) => t.status !== "scheduled").sort((a, b) => rank[a.status] - rank[b.status] || a.order - b.order).map((t) => t.item),
    scheduled: tagged.filter((t) => t.status === "scheduled").length,
    mastered: items.filter((i) => (byId.get(i.key)?.score ?? 0) >= MASTERED).length,
  };
}
