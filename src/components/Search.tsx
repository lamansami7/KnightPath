"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useGames } from "./account";
import { LESSONS } from "@/lib/chess/lessons";
import { OPENINGS } from "@/lib/chess/openings";
import { opponentOf } from "@/lib/types";

const PAGES: [string, string][] = [["Play Bots", "/play"], ["Play Online", "/play?tab=online"], ["My Games", "/games"], ["Game Review", "/review"], ["Analysis board", "/analysis"], ["Puzzles", "/tactics"], ["Puzzle Rush", "/rush"], ["Training plan", "/training"], ["Openings", "/openings"], ["Endgames", "/endgames"], ["Lessons", "/lessons"], ["Statistics", "/stats"], ["Settings", "/settings"], ["Connect Chess.com", "/connect"]];

export default function Search({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { games } = useGames();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const results = useMemo(() => {
    const all: [string, string, string][] = [
      ...PAGES.map(([label, href]) => ["Page", label, href] as [string, string, string]),
      ...games.map((g) => ["Game", `vs ${opponentOf(g)} · ${g.opening ?? "Unknown opening"}`, `/review/${g.id}`] as [string, string, string]),
      ...OPENINGS.map((o) => ["Opening", o.name, `/openings?id=${o.id}`] as [string, string, string]),
      ...LESSONS.map((l) => ["Lesson", l.title, `/lessons?lesson=${l.id}`] as [string, string, string]),
    ];
    return all.filter(([kind, label]) => `${kind} ${label}`.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
  }, [q, games]);
  const open = (href: string) => {
    onClose();
    router.push(href);
  };
  return (
    <div className="fixed inset-0 z-[60] bg-black/65 p-4 pt-[12vh] fade-in" onClick={onClose}>
      <div className="panel mx-auto max-w-lg overflow-hidden pop" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          className="w-full bg-transparent px-5 py-4 text-lg outline-none border-b border-line"
          placeholder="Search games, openings, lessons…"
          value={q}
          onChange={(e) => { setQ(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") { e.preventDefault(); setIndex(Math.min(results.length - 1, index + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setIndex(Math.max(0, index - 1)); }
            if (e.key === "Enter" && results[index]) open(results[index][2]);
          }}
        />
        <div className="max-h-[55vh] overflow-y-auto py-1">
          {results.map(([kind, label, href], i) => (
            <button key={href} onMouseEnter={() => setIndex(i)} onClick={() => open(href)} className={`flex w-full justify-between gap-3 px-5 py-2.5 text-left text-sm font-bold ${i === index ? "bg-panel3" : ""}`}>
              <span className="truncate">{label}</span><span className="text-muted font-normal">{kind}</span>
            </button>
          ))}
          {!results.length && <p className="px-5 py-4 text-muted text-sm">Nothing found.</p>}
        </div>
      </div>
    </div>
  );
}
