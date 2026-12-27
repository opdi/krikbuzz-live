function getBallBadge(ball) {
  if (ball.isWicket) {
    return { label: 'W', className: 'bg-red-600 text-white' };
  }
  if (ball.extraType === 'WIDE') {
    return { label: `${ball.totalRuns}WD`, className: 'bg-amber-900/90 text-amber-200 border border-amber-700' };
  }
  if (ball.extraType === 'NO_BALL') {
    return { label: `${ball.totalRuns}NB`, className: 'bg-amber-900/90 text-amber-200 border border-amber-700' };
  }
  if (ball.extraType === 'BYE') {
    return { label: `${ball.totalRuns}B`, className: 'bg-slate-800 text-slate-200 border border-slate-700' };
  }
  if (ball.extraType === 'LEG_BYE') {
    return { label: `${ball.totalRuns}LB`, className: 'bg-slate-800 text-slate-200 border border-slate-700' };
  }
  if (ball.batterRuns === 6) {
    return { label: '6', className: 'bg-purple-600 text-white' };
  }
  if (ball.batterRuns === 4) {
    return { label: '4', className: 'bg-emerald-600 text-white' };
  }
  return { label: String(ball.totalRuns), className: 'bg-slate-800 text-slate-200' };
}

export default function BallFeed({ balls, loading }) {
  return (
    <section aria-label="Ball-by-ball feed" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Ball-by-Ball Commentary
        </h2>
        <span className="text-xs text-slate-500">{balls.length} deliveries</span>
      </div>

      {loading ? (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-6 text-center text-sm text-slate-400">
          Loading deliveries...
        </div>
      ) : balls.length === 0 ? (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-6 text-center text-sm text-slate-400">
          No deliveries recorded yet. Waiting for the first ball...
        </div>
      ) : (
        <ol
          aria-live="polite"
          className="space-y-2.5 max-h-[34rem] overflow-y-auto pr-1"
        >
          {balls.map((b) => {
            const badge = getBallBadge(b);
            return (
              <li
                key={b.seq}
                className={`rounded-xl p-3.5 border text-sm space-y-2 ${
                  b.isWicket
                    ? 'bg-red-950/20 border-red-900/60'
                    : b.batterRuns === 4 || b.batterRuns === 6
                      ? 'bg-emerald-950/15 border-emerald-900/50'
                      : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`shrink-0 inline-flex h-8 min-w-[2rem] px-1.5 items-center justify-center rounded-lg font-mono text-xs font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-slate-100 truncate">
                        {b.bowler} to {b.batsman}
                      </p>
                      <p className="text-xs text-slate-400">
                        Inn {b.innings} • Over {b.over}.{b.ball ?? b.ballInOver} • #{b.seq}
                        {b.extraType !== 'NONE' ? ` • ${b.extraType}` : ''}
                        {b.isWicket ? ` • WICKET${b.wicketType ? ` (${b.wicketType})` : ''}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-slate-300">
                    +{b.totalRuns} run{b.totalRuns === 1 ? '' : 's'}
                  </span>
                </div>

                {b.commentary && (
                  <p className="text-xs sm:text-sm text-emerald-300/95 pl-11 leading-relaxed">
                    {b.commentary}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
