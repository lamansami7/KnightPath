"use client";

import { useId, useState, type ReactNode } from "react";
import { useDialogFocus } from "./useDialogFocus";

const COLORS = ["var(--success)", "var(--warning)", "var(--info)", "var(--danger)", "var(--surface)"];

export default function GameOver({ title, subtitle, celebrate, onClose, children }: { title: string; subtitle: string; celebrate?: boolean; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const ref = useDialogFocus<HTMLDivElement>(true, onClose);
  const [confetti] = useState(() => Array.from({ length: 40 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.6, time: 1.6 + Math.random() * 1.4, color: COLORS[i % COLORS.length] })));
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="absolute inset-0 z-40 flex items-center justify-center overflow-hidden fade-in" style={{ background: "rgba(0,0,0,.35)" }}>
      {celebrate && confetti.map((c, i) => <span key={i} aria-hidden="true" className="confetti" style={{ left: `${c.left}%`, background: c.color, animationDelay: `${c.delay}s`, animationDuration: `${c.time}s` }} />)}
      <div className="panel relative w-[min(300px,82%)] overflow-hidden text-center pop" style={{ animationDelay: ".45s" }}>
        <button type="button" className="absolute right-2 top-2 min-w-9 min-h-9 inline-flex items-center justify-center rounded-lg text-ink hover:bg-panel2" onClick={onClose} aria-label="Close game-over dialog">✕</button>
        <div className={`py-4 ${celebrate ? "bg-success text-on-success" : "bg-bubble-dark text-surface"}`}>
          <p id={titleId} className="text-2xl font-black">{title}</p>
          <p className="text-sm opacity-85">{subtitle}</p>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
