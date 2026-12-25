"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ColorBadge } from "./ui";
import type { GameRow } from "@/lib/types";
import { userResult } from "@/lib/types";

const ICON: Record<string, string> = { bullet: "🚀", blitz: "⚡", rapid: "⏱️", daily: "☀️" };

export const ROW_COLUMNS = "grid grid-cols-[1.5rem_minmax(0,1fr)_auto] md:grid-cols-[2rem_minmax(0,1fr)_4.5rem_6.5rem_3.5rem_6rem] items-center gap-2 md:gap-3";

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function GameTableHead({ leading }: { leading?: boolean }) {
  return (
    <div className="hidden md:flex items-center gap-3 px-3 py-2 border-b border-line text-xs font-bold text-muted">
      {leading && <span className="w-4" aria-hidden="true" />}
      <div className={`${ROW_COLUMNS} flex-1`}>
        <span aria-hidden="true" />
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
    <span className="flex min-w-0 items-center gap-2 text-sm leading-6">
      <ColorBadge color={color} />
      <span className={`truncate ${game.userColor === color ? "font-extrabold" : "font-semibold"}`}>{color === "w" ? game.whiteName : game.blackName}</span>
      <span className="text-muted text-xs shrink-0">{(color === "w" ? game.whiteRating : game.blackRating) ?? ""}</span>
    </span>
  );
  const score = game.result === "1-0" ? ["1", "0"] : game.result === "0-1" ? ["0", "1"] : game.result === "1/2-1/2" ? ["½", "½"] : ["–", "–"];
  const reviewed = game.analyzed && game.accuracyWhite != null;
  const accuracy = game.userColor === "b" ? game.accuracyBlack : game.accuracyWhite;
  const resultLabel = res === "win" ? "You won" : res === "loss" ? "You lost" : res === "draw" ? "Draw" : "Result unavailable";
  return (
    <div className="flex items-center gap-2 px-2 py-2 border-b border-line last:border-0 transition-colors hover:bg-panel2 sm:gap-3 sm:px-3">
      {leading}
      <Link href={`/review/${game.id}`} className={`${ROW_COLUMNS} flex-1 min-w-0 rounded-md`} aria-label={`Review game versus ${game.userColor === "w" ? game.blackName : game.whiteName}`}>
        <span className="text-center text-xl" title={game.timeClass ?? "game"} aria-hidden="true">{ICON[game.timeClass ?? ""] ?? "♟️"}</span>
        <span className="min-w-0">
          {player("w")}
          {player("b")}
          <span className="block truncate text-xs text-muted">{game.opening ?? "Unknown opening"}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted md:hidden">
            <span>{formatDate(game.date)}</span>
            {reviewed && <span>Accuracy {accuracy ?? "—"}</span>}
            <span>{game.moveCount ?? 0} moves</span>
          </span>
        </span>
        <span className="flex items-center justify-center gap-2">
          <span aria-hidden="true" className="flex flex-col text-center text-sm font-bold leading-6 text-muted"><span>{score[0]}</span><span>{score[1]}</span></span>
          {res && (
            <span role="img" aria-label={resultLabel} className={`w-6 h-6 rounded flex items-center justify-center text-sm font-black ${res === "win" ? "bg-success text-on-success" : res === "loss" ? "bg-danger text-on-danger" : "bg-draw text-accent-ink"}`}>
              <span aria-hidden="true">{res === "win" ? "+" : res === "loss" ? "−" : "="}</span>
            </span>
          )}
        </span>
        <span className="hidden md:flex justify-center">
          {reviewed ? (
            <span className="flex flex-col text-center text-sm font-bold leading-6" aria-label={`White accuracy ${game.accuracyWhite ?? "—"}, black accuracy ${game.accuracyBlack ?? "—"}`}><span>{game.accuracyWhite ?? "—"}</span><span>{game.accuracyBlack ?? "—"}</span></span>
          ) : (
            <span className="btn btn-gold !px-3 !py-1.5 text-xs">Review</span>
          )}
        </span>
        <span className="hidden md:block text-center text-sm text-muted">{game.moveCount ?? 0}</span>
        <span className="hidden md:block text-right text-xs text-muted">{formatDate(game.date)}</span>
      </Link>
      {trailing}
    </div>
  );
}
