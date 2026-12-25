import { winChance } from "@/lib/chess/engine";
import { CLASSES, type Classification, type Review } from "@/lib/chess/review";

export const KEY_CLASSES: Classification[] = ["brilliant", "great", "miss", "mistake", "blunder"];

export default function EvalGraph({ review, ply, onSelect }: { review: Review; ply: number; onSelect: (n: number) => void }) {
  if (!review.moves.length) return null;
  const values = [review.moves[0].before, ...review.moves.map((m) => m.after)].map((e) => winChance(e));
  const maxPly = Math.max(1, values.length - 1);
  const clampedPly = Math.max(0, Math.min(values.length - 1, ply));
  const x = (i: number) => (i / maxPly) * 300;
  const y = (v: number) => 75 - v * 0.7;
  const path = values.map((v, i) => `L${x(i)},${y(v)}`).join(" ");
  const select = (n: number) => onSelect(Math.max(0, Math.min(values.length - 1, n)));
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Game evaluation graph. Use arrow keys to select a move."
      aria-valuemin={0}
      aria-valuemax={values.length - 1}
      aria-valuenow={clampedPly}
      aria-valuetext={`Move ${clampedPly} of ${values.length - 1}`}
      className="relative h-24 cursor-pointer overflow-hidden rounded bg-bubble-dark focus-visible:outline-gold"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        select(Math.round(((e.clientX - box.left) / box.width) * (values.length - 1)));
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); select(clampedPly - 1); }
        else if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); select(clampedPly + 1); }
        else if (e.key === "Home") { e.preventDefault(); select(0); }
        else if (e.key === "End") { e.preventDefault(); select(values.length - 1); }
      }}
    >
      <svg viewBox="0 0 300 80" preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden="true">
        <path d={`M0,80 ${path} L300,80 Z`} fill="var(--surface)" />
        <line x1="0" x2="300" y1="40" y2="40" stroke="var(--muted)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <line x1={x(clampedPly)} x2={x(clampedPly)} y1="0" y2="80" stroke="var(--gold)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {review.moves.filter((m) => KEY_CLASSES.includes(m.cls)).map((m) => (
        <span key={m.ply} aria-hidden="true" className="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full ring-1 ring-black/40 badge-pop" style={{ left: `${(x(m.ply) / 300) * 100}%`, top: `${(y(values[m.ply]) / 80) * 100}%`, background: CLASSES[m.cls].color }} />
      ))}
    </div>
  );
}
