import { ClassIcon, CountUp, San } from "@/components/ui";
import { formatEval } from "@/lib/chess/engine";
import { CLASSES, countClasses, phaseScores, type Classification, type Review, type ReviewMove } from "@/lib/chess/review";
import type { GameRow } from "@/lib/types";
import EvalGraph from "./EvalGraph";
import PhaseMark from "./PhaseMark";

interface Props {
  game: GameRow;
  review: Review;
  fens: string[];
  ply: number;
  keyMoments: ReviewMove[];
  onSelect: (ply: number) => void;
  onClass: (color: "w" | "b", cls: Classification) => void;
}

export default function Summary({ game, review, fens, ply, keyMoments, onSelect, onClass }: Props) {
  const counts = { w: countClasses(review, "w"), b: countClasses(review, "b") };
  const phases = { w: phaseScores(review, fens, "w"), b: phaseScores(review, fens, "b") };
  return (
    <div className="p-3 page-enter">
      <EvalGraph review={review} ply={ply} onSelect={onSelect} />
      <div className="grid grid-cols-[1fr_auto_1fr] gap-2 my-3 items-center text-center">
        <div><p className="text-xs text-muted truncate">{game.whiteName}</p><p className="mx-auto mt-1 w-24 rounded bg-surface py-2 text-2xl font-black text-surface-ink"><CountUp value={review.accuracyWhite} /></p></div>
        <p className="text-xs font-bold text-muted">Accuracy</p>
        <div><p className="text-xs text-muted truncate">{game.blackName}</p><p className="mx-auto mt-1 w-24 rounded bg-bubble-dark py-2 text-2xl font-black text-surface"><CountUp value={review.accuracyBlack} /></p></div>
      </div>
      {(Object.keys(CLASSES) as Classification[]).filter((c) => c !== "forced").map((cls, i) => (
        <div key={cls} className="rise grid grid-cols-[3rem_1fr_3rem] items-center py-[3px] text-sm font-bold" style={{ animationDelay: `${i * 35}ms` }}>
          <button className="text-center rounded hover:bg-panel2" style={{ color: CLASSES[cls].color }} onClick={() => onClass("w", cls)}>{counts.w[cls]}</button>
          <span className="flex items-center justify-center gap-2"><ClassIcon cls={cls} /><span className="w-20">{CLASSES[cls].label}</span></span>
          <button className="text-center rounded hover:bg-panel2" style={{ color: CLASSES[cls].color }} onClick={() => onClass("b", cls)}>{counts.b[cls]}</button>
        </div>
      ))}
      <div className="mt-2 border-t border-line pt-2">
        {(["Opening", "Middlegame", "Endgame"] as const).map((p) => (
          <div key={p} className="grid grid-cols-[3rem_1fr_3rem] items-center py-1 text-sm font-bold text-center">
            <PhaseMark score={phases.w[p]} />
            <span>{p}</span>
            <PhaseMark score={phases.b[p]} />
          </div>
        ))}
      </div>
      {keyMoments.length > 0 && (
        <div className="mt-2 border-t border-line pt-2">
          <p className="text-xs font-bold text-muted mb-1">Critical moments</p>
          {keyMoments.slice(0, 8).map((m) => (
            <button key={m.ply} onClick={() => onSelect(m.ply)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-sm font-bold hover:bg-panel2">
              <ClassIcon cls={m.cls} size={18} />
              <span className="flex items-center gap-1">{Math.ceil(m.ply / 2)}{m.color === "w" ? "." : "…"} <San san={m.san} /></span>
              <span className="ml-auto text-xs text-muted">{formatEval(m.before)} → {formatEval(m.after)}</span>
            </button>
          ))}
        </div>
      )}
      <p className="text-[11px] text-muted mt-2">Accuracy and move ratings are KnightPath&apos;s Stockfish estimates, not official Chess.com figures, so they can differ.</p>
    </div>
  );
}
