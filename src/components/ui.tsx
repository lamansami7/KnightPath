"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import GearButton from "./QuickSettings";
import { Piece } from "./Board";
import { CLASSES, type Classification } from "@/lib/chess/review";

export function PageTitle({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="text-muted text-sm mt-1">{sub}</p>}
      </div>
      {children}
    </header>
  );
}

export function Chips<T extends string | number>({ value, options, onChange }: { value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={`chip ${value === v ? "chip-on" : ""}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function ClassIcon({ cls, size = 20 }: { cls: Classification; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full font-extrabold text-white leading-none" style={{ width: size, height: size, background: CLASSES[cls].color, fontSize: size * 0.5 }} title={CLASSES[cls].label}>
      {CLASSES[cls].symbol}
    </span>
  );
}

export function Empty({ icon, title, children, href, action }: { icon: string; title: string; children?: ReactNode; href?: string; action?: string }) {
  return (
    <div className="panel p-10 text-center">
      <p className="text-4xl">{icon}</p>
      <p className="font-bold mt-3">{title}</p>
      {children && <div className="text-muted text-sm mt-1 max-w-md mx-auto">{children}</div>}
      {href && <Link href={href} className="btn btn-gold mt-5">{action}</Link>}
    </div>
  );
}

/** Board on the left, side panel on the right, like a chess.com game screen. */
/** `compact` is for a board embedded in a longer page, where the side column must not take the full screen. */
export function BoardLayout({ board, side, top, bottom, bar, fill, compact }: { board: ReactNode; side: ReactNode; top?: ReactNode; bottom?: ReactNode; bar?: ReactNode; fill?: boolean; compact?: boolean }) {
  return (
    <div className="grid gap-4 xl:gap-8 lg:justify-center lg:grid-cols-[minmax(0,calc(100vh-134px))_minmax(330px,500px)] items-start">
      <div className="board-column">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">{top ?? <div className="h-8" />}</div>
          <GearButton />
        </div>
        <div className="flex gap-2 items-stretch">
          {bar}
          <div className="flex-1 min-w-0">{board}</div>
        </div>
        {bottom}
      </div>
      <div className={`min-w-0 flex flex-col gap-3 ${compact ? "" : `lg:sticky lg:top-3 lg:h-[calc(100vh-1.5rem)] ${fill ? "" : "lg:overflow-y-auto lg:[&>*]:shrink-0"}`}`}>{side}</div>
    </div>
  );
}

export function PlayerStrip({ name, rating, right, avatar, extra }: { name: string; rating?: number | null; right?: ReactNode; avatar?: ReactNode | string | null; extra?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 py-1.5 min-h-[52px]">
      {typeof avatar === "string" && avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatar} alt="" className="w-10 h-10 rounded object-cover" />
      ) : (
        (avatar ?? <span className="w-10 h-10 rounded bg-panel3 flex items-center justify-center font-bold">{name.slice(0, 1).toUpperCase()}</span>)
      )}
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-sm font-bold">{name} {rating != null && <span className="text-muted font-normal">({rating})</span>}</span>
        <span className="block h-4 text-xs text-muted">{extra}</span>
      </span>
      <span className="ml-auto">{right}</span>
    </div>
  );
}

const START_COUNTS: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const POINTS: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Pieces `color` has captured, plus the material lead, as shown under a player's name. */
export function Captured({ fen, color }: { fen: string; color: "w" | "b" }) {
  const placed = fen.split(" ")[0];
  const count = (ch: string) => placed.split(ch).length - 1;
  const enemy = color === "w" ? "b" : "w";
  const material = (c: "w" | "b") => Object.keys(POINTS).reduce((sum, t) => sum + POINTS[t] * count(c === "w" ? t.toUpperCase() : t), 0);
  const lead = material(color) - material(enemy);
  return (
    <span className="flex items-center">
      {Object.keys(START_COUNTS).map((t) => {
        const taken = Math.max(0, START_COUNTS[t] - count(enemy === "w" ? t.toUpperCase() : t));
        return taken > 0 && (
          <span key={t} className="flex mr-1">
            {Array.from({ length: taken }, (_, i) => <Piece key={i} code={`${enemy}${t.toUpperCase()}`} className="w-4 h-4 -mr-2 last:mr-0" />)}
          </span>
        );
      })}
      {lead > 0 && <span className="ml-1">+{lead}</span>}
    </span>
  );
}

export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 800);
      setShown(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

/** Move notation with a piece icon in place of the letter, like a score sheet with figurines. */
export function San({ san }: { san: string; color?: "w" | "b" }) {
  if (!/^[KQRBN]/.test(san)) return <>{san}</>;
  return (
    <span className="inline-flex items-center h-5">
      <Piece code={`w${san[0]}`} className="w-5 h-5 -ml-0.5" />
      {san.slice(1)}
    </span>
  );
}

export function Progress({ value, max, label }: { value: number; max: number; label?: string }) {
  const percent = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Progress"} className="h-2.5 rounded-full bg-panel3 overflow-hidden">
      <div className="h-full rounded-full bg-gold transition-all duration-500" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="grid text-sm font-bold shrink-0" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`py-2 capitalize border-b-4 transition-colors ${value === id ? "border-gold" : "border-transparent text-muted hover:text-ink"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Shown instead of personal data when a visitor has no KnightPath account yet. */
export function AuthPrompt({ title = "Sign in to continue", children }: { title?: string; children?: ReactNode }) {
  // window.location differs between server and client, which is exactly the
  // kind of divergence React hydration reports. Adjust state during render
  // (the pattern used by Board/AppShell): adjusted before commit, so the
  // hydrated tree is consistent and the server render stays "".
  const [suffix, setSuffix] = useState("");
  if (suffix === "" && typeof window !== "undefined") {
    setSuffix(`?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }
  return (
    <div className="panel p-8 text-center max-w-lg mx-auto" role="status">
      <p className="text-4xl" aria-hidden="true">🔒</p>
      <h2 className="text-xl font-extrabold mt-3">{title}</h2>
      <p className="text-muted text-sm mt-1 max-w-md mx-auto">
        {children ?? "Your games, analysis and training are saved to your own account. Create a free account to save progress — visitors can always browse lessons, tactics and the analysis board without signing in."}
      </p>
      <div className="flex flex-wrap justify-center gap-2 mt-5">
        <Link href={`/auth/signup${suffix}`} className="btn btn-gold">Create free account</Link>
        <Link href={`/auth/login${suffix}`} className="btn btn-gray">Log in</Link>
      </div>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="panel p-6 text-center" role="alert">
      <p className="font-bold text-danger">{message}</p>
      {onRetry && <button className="btn btn-gray mt-3" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-14 rounded-lg bg-panel2 animate-pulse" />)}
    </div>
  );
}
