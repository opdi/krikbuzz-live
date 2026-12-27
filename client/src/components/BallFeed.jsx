function getEventBadge(ball) {
  if (ball.isWicket) {
    return { label: 'W', cls: 'bg-red-600 text-white border-red-700' };
  }
  if (ball.batterRuns === 6) {
    return { label: '6', cls: 'bg-emerald-600 text-white border-emerald-700' };
  }
  if (ball.batterRuns === 4) {
    return { label: '4', cls: 'bg-blue-600 text-white border-blue-700' };
  }
  if (ball.extraType && ball.extraType !== 'NONE') {
    const short =
      ball.extraType === 'WIDE'
        ? 'WD'
        : ball.extraType === 'NO_BALL'
          ? 'NB'
          : ball.extraType === 'LEG_BYE'
            ? 'LB'
            : 'B';
    return { label: short, cls: 'bg-amber-500 text-white border-amber-600' };
  }
  if (ball.totalRuns === 0) {
    return { label: '0', cls: 'bg-slate-200 text-slate-700 border-slate-300' };
  }
  return { label: String(ball.totalRuns), cls: 'bg-slate-100 text-slate-800 border-slate-300' };
}

export default function BallFeed({ balls, loading }) {
  // Display newest deliveries at the top without mutating canonical ascending store state
  const orderedBalls = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section
      aria-label="Ball-by-ball commentary"
      className="rounded-xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-100">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800">
          Live Commentary
        </h2>
        <span className="text-xs font-medium text-slate-500">
          {balls.length} {balls.length === 1 ? 'delivery' : 'deliveries'} • Newest first
        </span>
      </div>

      {loading ? (
        <div className="space-y-2.5 animate-pulse">
          <div className="h-14 rounded-lg bg-slate-100" />
          <div className="h-14 rounded-lg bg-slate-100" />
          <div className="h-14 rounded-lg bg-slate-100" />
        </div>
      ) : orderedBalls.length === 0 ? (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-6 text-center text-sm text-slate-500">
          No deliveries recorded yet. Waiting for the next ball...
        </div>
      ) : (
        <ol className="space-y-2.5" aria-live="polite">
          {orderedBalls.map((ball) => {
            const badge = getEventBadge(ball);
            const overLabel = `${Math.max(0, (ball.over ?? 1) - 1)}.${ball.ballInOver ?? ball.ball ?? 0}`;
            return (
              <li
                key={ball.seq}
                className="rounded-lg bg-slate-50/70 border border-slate-200 px-3.5 py-3 space-y-1.5 hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold ${badge.cls}`}
                  >
                    {badge.label}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800">
                        Inn {ball.innings} • {overLabel}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">#{ball.seq}</span>
                    </div>

                    <p className="text-sm text-slate-800 mt-0.5">
                      <span className="font-semibold text-slate-900">{ball.bowler}</span> to{' '}
                      <span className="font-semibold text-slate-900">{ball.batsman}</span>,{' '}
                      {ball.isWicket ? (
                        <span className="text-red-600 font-bold">
                          WICKET ({ball.wicketType || 'OUT'})!
                        </span>
                      ) : ball.extraType && ball.extraType !== 'NONE' ? (
                        <span className="text-amber-700 font-medium">
                          {ball.extraType.replace('_', ' ')} (+{ball.extras}), {ball.totalRuns} total run(s)
                        </span>
                      ) : ball.batterRuns === 0 ? (
                        <span className="text-slate-600">no run</span>
                      ) : (
                        <span className="text-slate-900 font-medium">
                          {ball.batterRuns} {ball.batterRuns === 1 ? 'run' : 'runs'}
                        </span>
                      )}
                    </p>

                    {ball.commentary && (
                      <p className="mt-1.5 text-xs sm:text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5 leading-relaxed">
                        {ball.commentary}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
