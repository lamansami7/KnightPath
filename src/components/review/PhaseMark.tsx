import { ClassIcon } from "@/components/ui";
import type { Classification } from "@/lib/chess/review";

export default function PhaseMark({ score }: { score: number | null }) {
  if (score == null) return <span className="text-muted">–</span>;
  const cls: Classification = score >= 90 ? "best" : score >= 80 ? "excellent" : score >= 68 ? "good" : score >= 55 ? "inaccuracy" : score >= 40 ? "mistake" : "blunder";
  return <span className="flex justify-center" title={`${score}% accuracy`}><ClassIcon cls={cls} size={22} /><span className="sr-only">{score}% accuracy</span></span>;
}

