export interface Log {
  activity: string;
  createdAt: string;
}

export interface PlanItem {
  activity: "tactics" | "review" | "endgame" | "opening" | "lesson";
  label: string;
  href: string;
  target: number;
  done: number;
}

const DAY = 86400000;

/** A plan shaped by the player's biggest weakness and available minutes. */
export function dailyPlan(logs: Log[], minutes: number, top: { category: string; themes: string[] } | undefined, now = new Date()): PlanItem[] {
  const today = now.toDateString();
  const done = (activity: string) => logs.filter((l) => l.activity === activity && new Date(l.createdAt).toDateString() === today).length;
  const rotation = (["lesson", "endgame", "opening"] as const)[now.getDay() % 3];
  const third = top?.category === "Endgame" ? "endgame" : top?.category === "Opening" ? "opening" : rotation;
  const make = (activity: PlanItem["activity"], label: string, href: string, target: number): PlanItem => ({ activity, label, href, target, done: done(activity) });
  const extra = {
    lesson: make("lesson", "Take a lesson", "/lessons", 1),
    endgame: make("endgame", "Practise an endgame", "/endgames", 1),
    opening: make("opening", "Drill an opening line", "/openings", 1),
  };
  return [
    make("tactics", "Solve puzzles", top?.themes.length ? "/tactics?theme=foryou" : "/tactics", Math.max(3, Math.round(minutes / 4))),
    make("review", "Fix mistakes from your games", "/training#drill", Math.max(2, Math.round(minutes / 10))),
    extra[third],
  ];
}

/** Consecutive days with training. Today not yet trained does not break the streak. */
export function streak(logs: Log[], now = new Date()): number {
  const days = new Set(logs.map((l) => new Date(l.createdAt).toDateString()));
  let cursor = now.getTime();
  if (!days.has(new Date(cursor).toDateString())) cursor -= DAY;
  let count = 0;
  while (days.has(new Date(cursor).toDateString())) {
    count++;
    cursor -= DAY;
  }
  return count;
}

export function lastSevenDays(logs: Log[], now = new Date()): { label: string; value: number }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getTime() - (6 - i) * DAY);
    return { label: d.toLocaleDateString("en-US", { weekday: "short" }), value: logs.filter((l) => new Date(l.createdAt).toDateString() === d.toDateString()).length };
  });
}
