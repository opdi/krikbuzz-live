export default function StatsPanel({ balls }) {
  if (balls.length === 0) {
    return (
      <section className="rounded-xl bg-white border border-slate-200 shadow-sm p-6 text-center text-sm text-slate-500">
        No deliveries recorded yet. Match statistics will appear once play begins.
      </section>
    );
  }

  const fours = balls.filter((b) => b.batterRuns === 4).length;
  const sixes = balls.filter((b) => b.batterRuns === 6).length;
  const dots = balls.filter((b) => b.totalRuns === 0 && b.isLegal).length;
  const wickets = balls.filter((b) => b.isWicket).length;
  const extras = balls.reduce((sum, b) => sum + (b.extras ?? 0), 0);

  const stats = [
    { label: 'Total Deliveries', value: balls.length },
    { label: 'Fours (4s)', value: fours },
    { label: 'Sixes (6s)', value: sixes },
    { label: 'Dot Balls', value: dots },
    { label: 'Wickets', value: wickets },
    { label: 'Extras', value: extras },
  ];

  return (
    <section aria-label="Match Statistics" className="rounded-xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 pb-2 border-b border-slate-100">
        Match Summary Stats
      </h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <p className="text-xs text-slate-500">{s.label}</p>
            <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">{s.value}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
