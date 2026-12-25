import type { RefObject } from "react";
import { ClassIcon, San } from "@/components/ui";
import { BAD, CLASSES, type Review } from "@/lib/chess/review";

export default function MoveList({ boxRef, replayMoves, review, ply, go }: { boxRef: RefObject<HTMLDivElement | null>; replayMoves: { san: string }[]; review: Review; ply: number; go: (n: number) => void }) {
  const cell = (n: number) => {
    if (n > replayMoves.length) return <span />;
    const cls = review.moves[n - 1].cls;
    return (
      <button type="button" data-ply={n} aria-current={ply === n ? "step" : undefined} onClick={() => go(n)} className={`flex items-center gap-1.5 rounded px-2 py-1 min-h-9 text-left font-bold ${ply === n ? "bg-panel3 text-gold-hi" : "hover:bg-panel2"}`}>
        <ClassIcon cls={cls} size={16} />
        <span style={BAD.includes(cls) || cls === "brilliant" || cls === "great" ? { color: CLASSES[cls].color } : undefined}><San san={replayMoves[n - 1].san} color={n % 2 ? "w" : "b"} /></span>
      </button>
    );
  };
  return (
    <div ref={boxRef} className="max-h-72 lg:max-h-none min-h-0 overflow-y-auto p-2 text-sm page-enter">
      {Array.from({ length: Math.ceil(replayMoves.length / 2) }, (_, i) => (
        <div key={i} className="grid grid-cols-[2.5rem_1fr_1fr] items-center">
          <span className="text-muted">{i + 1}.</span>
          {cell(i * 2 + 1)}
          {cell(i * 2 + 2)}
        </div>
      ))}
    </div>
  );
}

