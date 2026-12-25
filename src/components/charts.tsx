/** Small dependency-free SVG charts. They only ever draw data they are given. */

export function LineChart({ values, labels, height = 120 }: { values: number[]; labels?: [string, string]; height?: number }) {
  if (values.length < 2) return <p className="text-sm text-muted py-6 text-center">Not enough data for a chart yet.</p>;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 300},${92 - ((v - min) / span) * 84}`).join(" ");
  return (
    <figure>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={`Trend from ${values[0]} to ${values[values.length - 1]}, lowest ${min}, highest ${min + span}`}>
        <polygon points={`0,100 ${points} 300,100`} fill="var(--gold)" opacity=".12" />
        <polyline points={points} fill="none" stroke="var(--gold)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-xs text-muted">
        <span>{labels?.[0] ?? `Low ${min}`}</span>
        <span>{labels?.[1] ?? `High ${min + span}`}</span>
      </figcaption>
    </figure>
  );
}

export function BarChart({ data, height = 90 }: { data: { label: string; value: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-1" style={{ height: height + 18 }}>
      {data.map((d, i) => (
        <div key={i} className="flex-1 flex flex-col items-center justify-end h-full" role="img" aria-label={`${d.label}: ${d.value}`} title={`${d.label}: ${d.value}`}>
          <div className="w-full rounded-t bg-gold transition-all duration-500" style={{ height: d.value ? Math.max(3, (d.value / max) * height) : 0 }} />
          <span className="text-[10px] text-muted truncate max-w-full h-[18px]">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Donut({ wins, draws, losses, size = 120 }: { wins: number; draws: number; losses: number; size?: number }) {
  const total = wins + draws + losses;
  if (!total) return null;
  const parts = [[wins, "var(--success)"], [draws, "var(--draw)"], [losses, "var(--danger)"]] as const;
  return (
    <svg viewBox="0 0 42 42" style={{ width: size, height: size }} className="-rotate-90 shrink-0" role="img" aria-label={`${wins} wins, ${draws} draws, ${losses} losses`}>
      {parts.map(([n, color], i) => {
        const offset = (parts.slice(0, i).reduce((sum, p) => sum + p[0], 0) / total) * 100;
        const part = (n / total) * 100;
        return <circle key={color} cx="21" cy="21" r="15.915" fill="none" stroke={color} strokeWidth="6" strokeDasharray={`${part} ${100 - part}`} strokeDashoffset={-offset} />;
      })}
    </svg>
  );
}
