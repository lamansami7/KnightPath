export type ClockColor = "w" | "b";

export type ParsedTimeControl =
  | { valid: true; baseSec: number; incSec: number; initialMs: number; incMs: number; label: string }
  | { valid: false; baseSec: 0; incSec: 0; initialMs: 0; incMs: 0; label: string };

export type ClockPair = { w: number; b: number };

export type ActiveClocks = {
  w: number;
  b: number;
  flagged: ClockColor | null;
};

export type MoveClockResult = {
  next: ClockPair;
  flagged: boolean;
  flaggedColor: ClockColor | null;
};

const TIME_CONTROL_RE = /^(\d{1,3})\+(\d{1,3})$/;

export const MIN_BASE_SEC = 1;
export const MAX_BASE_SEC = 10800;
export const MIN_INC_SEC = 0;
export const MAX_INC_SEC = 180;

export function oppositeClockColor(color: ClockColor): ClockColor {
  return color === "w" ? "b" : "w";
}

export function parseTimeControl(tc: unknown): ParsedTimeControl {
  if (typeof tc !== "string") {
    return { valid: false, baseSec: 0, incSec: 0, initialMs: 0, incMs: 0, label: "" };
  }
  const match = TIME_CONTROL_RE.exec(tc.trim());
  if (!match) {
    return { valid: false, baseSec: 0, incSec: 0, initialMs: 0, incMs: 0, label: "" };
  }
  const baseSec = Number(match[1]);
  const incSec = Number(match[2]);
  if (
    !Number.isInteger(baseSec) ||
    !Number.isInteger(incSec) ||
    baseSec < MIN_BASE_SEC ||
    baseSec > MAX_BASE_SEC ||
    incSec < MIN_INC_SEC ||
    incSec > MAX_INC_SEC
  ) {
    return { valid: false, baseSec: 0, incSec: 0, initialMs: 0, incMs: 0, label: "" };
  }
  const mins = baseSec / 60;
  const minLabel = Number.isInteger(mins) ? `${mins} min` : `${baseSec}s`;
  return {
    valid: true,
    baseSec,
    incSec,
    initialMs: baseSec * 1000,
    incMs: incSec * 1000,
    label: incSec > 0 ? `${mins} | ${incSec}` : minLabel,
  };
}

const MINUTE_TIME_CONTROL_RE = /^(\d{1,2})\+(\d{1,2})$/;

/**
 * Parses UI / bot / online time controls expressed as `minutes+incrementSeconds`
 * (e.g. `"1+0"`, `"3+2"`, `"5+0"`, `"10+0"`, `"15+10"`).
 * Also accepts seconds-based base >= 180 when needed, returning exact `initialMs` and `incMs`.
 */
export function parseMinuteTimeControl(
  tc: unknown,
  limits: { maxMinutes?: number; maxIncSec?: number } = {}
): ParsedTimeControl {
  if (typeof tc !== "string") {
    return { valid: false, baseSec: 0, incSec: 0, initialMs: 0, incMs: 0, label: "" };
  }
  const match = MINUTE_TIME_CONTROL_RE.exec(tc.trim());
  if (!match) {
    return { valid: false, baseSec: 0, incSec: 0, initialMs: 0, incMs: 0, label: "" };
  }
  const baseMin = Number(match[1]);
  const incSec = Number(match[2]);
  const maxMin = limits.maxMinutes ?? 60;
  const maxInc = limits.maxIncSec ?? 60;
  if (
    !Number.isInteger(baseMin) ||
    !Number.isInteger(incSec) ||
    baseMin < 1 ||
    baseMin > maxMin ||
    incSec < 0 ||
    incSec > maxInc
  ) {
    return { valid: false, baseSec: 0, incSec: 0, initialMs: 0, incMs: 0, label: "" };
  }
  const baseSec = baseMin * 60;
  return {
    valid: true,
    baseSec,
    incSec,
    initialMs: baseSec * 1000,
    incMs: incSec * 1000,
    label: incSec > 0 ? `${baseMin} | ${incSec}` : `${baseMin} min`,
  };
}

export function formatClock(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safeMs <= 0) return "0:00";
  if (safeMs < 20000) {
    const totalTenths = Math.floor(safeMs / 100);
    const mins = Math.floor(totalTenths / 600);
    const secs = Math.floor((totalTenths % 600) / 10);
    const tenths = totalTenths % 10;
    return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
  }
  const totalSeconds = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function isLowTime(ms: number, thresholdMs = 20000): boolean {
  return Number.isFinite(ms) && ms <= thresholdMs;
}

/**
 * Computes live remaining clocks for an active game where `turn`'s clock started
 * at `turnStartedAt` and current timestamp is `now`.
 * Never deducts negative elapsed time (guards against clock skew).
 */
export function computeActiveClocks(
  clocks: ClockPair,
  turn: ClockColor,
  turnStartedAt: number,
  now: number
): ActiveClocks {
  const safeW = Math.max(0, Number.isFinite(clocks.w) ? clocks.w : 0);
  const safeB = Math.max(0, Number.isFinite(clocks.b) ? clocks.b : 0);
  const elapsed = Math.max(0, now - turnStartedAt);

  const w = turn === "w" ? Math.max(0, safeW - elapsed) : safeW;
  const b = turn === "b" ? Math.max(0, safeB - elapsed) : safeB;

  let flagged: ClockColor | null = null;
  if (turn === "w" && safeW - elapsed <= 0) flagged = "w";
  if (turn === "b" && safeB - elapsed <= 0) flagged = "b";

  return { w, b, flagged };
}

/**
 * Settles a single move's clock transition:
 * 1. Deducts elapsed time from `mover`.
 * 2. If remaining <= 0, flag has fallen — increment is NOT added and remaining clamps to 0.
 * 3. Otherwise adds `incMs` (clamped >= 0).
 */
export function settleMoveClock(
  clocks: ClockPair,
  mover: ClockColor,
  elapsedMs: number,
  incMs: number
): MoveClockResult {
  const safeW = Math.max(0, Number.isFinite(clocks.w) ? clocks.w : 0);
  const safeB = Math.max(0, Number.isFinite(clocks.b) ? clocks.b : 0);
  const safeElapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const safeInc = Math.max(0, Number.isFinite(incMs) ? incMs : 0);

  if (mover === "w") {
    const afterUse = safeW - safeElapsed;
    if (afterUse <= 0) {
      return { next: { w: 0, b: safeB }, flagged: true, flaggedColor: "w" };
    }
    return { next: { w: afterUse + safeInc, b: safeB }, flagged: false, flaggedColor: null };
  }

  const afterUse = safeB - safeElapsed;
  if (afterUse <= 0) {
    return { next: { w: safeW, b: 0 }, flagged: true, flaggedColor: "b" };
  }
  return { next: { w: safeW, b: afterUse + safeInc }, flagged: false, flaggedColor: null };
}

/**
 * Synchronizes client display time to server time using the offset captured from
 * a server response (`serverNow - clientReceivedAtMs`), preventing browser clock skew
 * from corrupting local clock display.
 */
export function estimateServerNow(serverNowMs: number, clientReceivedAtMs: number, clientNowMs: number): number {
  const delta = Math.max(0, clientNowMs - clientReceivedAtMs);
  return serverNowMs + delta;
}
