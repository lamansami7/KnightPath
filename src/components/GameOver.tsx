"use client";

import { useState, type ReactNode } from "react";

const COLORS = ["#81b64c", "#f7c631", "#5c8bb0", "#fa412d", "#ffffff"];

export default function GameOver({ title, subtitle, celebrate, onClose, children }: { title: string; subtitle: string; celebrate?: boolean; onClose: () => void; children: ReactNode }) {
  const [confetti] = useState(() => Array.from({ length: 40 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.6, time: 1.6 + Math.random() * 1.4, color: COLORS[i % COLORS.length] })));
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center overflow-hidden fade-in" style={{ background: "rgba(0,0,0,.35)" }}>
      {celebrate && confetti.map((c, i) => <span key={i} className="confetti" style={{ left: `${c.left}%`, background: c.color, animationDelay: `${c.delay}s`, animationDuration: `${c.time}s` }} />)}
      <div className="panel relative w-[min(300px,82%)] overflow-hidden text-center pop" style={{ animationDelay: ".45s" }}>
        <button className="absolute right-2 top-2 text-white/80" onClick={onClose} aria-label="Close">✕</button>
        <div className={`py-4 text-white ${celebrate ? "bg-[#81b64c]" : "bg-[#454340]"}`}>
          <p className="text-2xl font-black">{title}</p>
          <p className="text-sm opacity-85">{subtitle}</p>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
