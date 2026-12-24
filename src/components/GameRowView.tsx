"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { GameRow } from "@/lib/types";
import { userResult } from "@/lib/types";

const ICON: Record<string, string> = { bullet: "🚀", blitz: "⚡", rapid: "⏱️", daily: "☀️" };

export const ROW_COLUMNS = "grid grid-cols-[2rem_minmax(0,1fr)_auto_auto] md:grid-cols-[2rem_minmax(0,1fr)_4.5rem_6.5rem_3.5rem_6rem] items-center gap-3";

export function GameTableHead({ leading }: { leading?: boolean }) {
  return (
    <div className="hidden md:flex items-center gap-3 px-3 py-2 border-b border-line text-xs font-bold text-muted">
      {leading && <span className="w-4" />}
      <div className={`${ROW_COLUMNS} flex-1`}>
        <span />
        <span>Players</span>
        <span className="text-center">Result</span>
        <span className="text-center">Accuracy</span>
        <span className="text-center">Moves</span>
        <span className="text-right">Date</span>
      </div>
    </div>
  );
}

export default function GameRowView({ game, leading, trailing }: { game: GameRow; leading?: ReactNode; trailing?: ReactNode }) {
  const res = userResult(game);
  const player = (color: "w" | "b") => (
    <span className="flex items-center gap-2 text-sm leading-6">
      <span className={`w-3 h-3 rounded-[3px] shrink-0 border border-black/40 ${color === "b" ? "bg-[#3d3a37]" : "bg-white"}`} />
      <span className={`truncate ${game.userColor === color ? "font-extrabold" : "font-semibold"}`}>{color === "w" ? game.whiteName : game.blackName}</span>
      <span className="text-muted text-xs">{(color === "w" ? game.whiteRating : game.blackRating) ?? ""}</span>
    </span>
  );
  const score = game.result === "1-0" ? ["1", "0"] : game.result === "0-1" ? ["0", "1"] : game.result === "1/2-1/2" ? ["½", "½"] : ["–", "–"];
  const reviewed = game.analyzed && game.accuracyWhite != null;
  return (
    <div className="flex items-center gap-3 px-3 py-2 border-b border-line last:border-0 transition-colors hover:bg-panel2">
      {leading}
      <Link href={`/review/${game.id}`} className={`${ROW_COLUMNS} flex-1 min-w-0`}>
        <span className="text-center text-xl" title={game.timeClass ?? "game"}>{ICON[game.timeClass ?? ""] ?? "♟️"}</span>
        <span className="min-w-0">
          {player("w")}
          {player("b")}
          <span className="block truncate text-xs text-muted">{game.opening ?? "Unknown opening"}</span>
        </span>
        <span className="flex items-center justify-center gap-2">
          <span className="flex flex-col text-center text-sm font-bold leading-6 text-muted"><span>{score[0]}</span><span>{score[1]}</span></span>
          {res && (
            <span className={`w-5 h-5 rounded flex items-center justify-center text-sm font-black text-white ${res === "win" ? "bg-[#81b64c]" : res === "loss" ? "bg-[#fa412d]" : "bg-[#8b8987]"}`}>
              {res === "win" ? "+" : res === "loss" ? "−" : "="}
            </span>
          )}
        </span>
        <span className="flex justify-center">
          {reviewed ? (
            <span className="flex md:flex-col gap-1 md:gap-0 text-center text-sm font-bold leading-6 tabular-nums"><span>{game.accuracyWhite}</span><span>{game.accuracyBlack}</span></span>
          ) : (
            <span className="btn btn-gold !px-3 !py-1.5 text-xs">Review</span>
          )}
        </span>
        <span className="hidden md:block text-center text-sm text-muted tabular-nums">{game.moveCount}</span>
        <span className="hidden md:block text-right text-xs text-muted">{game.date ? new Date(game.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—"}</span>
      </Link>
      {trailing}
    </div>
  );
}
