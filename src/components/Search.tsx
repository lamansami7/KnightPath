"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useGames } from "./account";
import { Kbd } from "./ui";
import { useDialogFocus } from "./useDialogFocus";
import { LESSONS } from "@/lib/chess/lessons";
import { OPENINGS } from "@/lib/chess/openings";
import { opponentOf } from "@/lib/types";

const PAGES: [string, string][] = [["Play Bots", "/play"], ["Play Online", "/play?tab=online"], ["My Games", "/games"], ["Game Review", "/review"], ["Analysis board", "/analysis"], ["Puzzles", "/tactics"], ["Puzzle Rush", "/rush"], ["Training plan", "/training"], ["Openings", "/openings"], ["Endgames", "/endgames"], ["Lessons", "/lessons"], ["Statistics", "/stats"], ["Settings", "/settings"], ["Connect Chess.com", "/connect"]];

export default function Search({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { games } = useGames();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const ref = useDialogFocus<HTMLDivElement>(true, onClose);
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
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Search KnightPath" tabIndex={-1} className="panel mx-auto max-w-lg overflow-hidden pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-3">
          <input
            data-autofocus
            type="search"
            role="combobox"
            aria-label="Search games, openings, lessons, and pages"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={results[index] ? `search-result-${index}` : undefined}
            className="min-w-0 flex-1 bg-transparent px-2 py-4 text-lg outline-none"
            placeholder="Search games, openings, lessons…"
            value={q}
            onChange={(e) => { setQ(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(Math.max(0, results.length - 1), i + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
              if (e.key === "Enter" && results[index]) open(results[index][2]);
            }}
          />
          <button type="button" onClick={onClose} aria-label="Close search" className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel2">✕</button>
        </div>
        <div id="search-results" role="listbox" aria-label="Search results" className="max-h-[55vh] overflow-y-auto py-1">
          {results.map(([kind, label, href], i) => (
            <button id={`search-result-${i}`} role="option" aria-selected={i === index} type="button" key={href} onMouseEnter={() => setIndex(i)} onClick={() => open(href)} className={`flex w-full justify-between gap-3 px-5 py-3 text-left text-sm font-bold ${i === index ? "bg-panel3 text-gold-hi" : ""}`}>
              <span className="truncate">{label}</span><span className="text-muted font-normal shrink-0">{kind}</span>
            </button>
          ))}
          {!results.length && <p className="px-5 py-4 text-muted text-sm" role="status">Nothing found. Try another search.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2 text-xs text-muted">
          <Kbd>↑</Kbd><Kbd>↓</Kbd><span>navigate</span><Kbd>Enter</Kbd><span>open</span><Kbd>Esc</Kbd><span>close</span>
        </div>
      </div>
    </div>
  );
}
