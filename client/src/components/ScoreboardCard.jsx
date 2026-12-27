export default function ScoreboardCard({ match, scoreboard, currentInnings, loading, balls = [] }) {
  if (!match) return null;

  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const recentBalls = balls.slice(-6);

  return (
    <section
      aria-label="Live scoreboard"
      className="rounded-xl bg-slate-900 text-white shadow-md overflow-hidden border border-slate-800"
    >
      <div className="px-4 sm:px-6 py-4 sm:py-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                {match.status || 'LIVE'}
              </span>
              <span className="text-xs font-medium text-slate-300">
                Innings {currentInnings}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-white mt-1">
              {match.teamA} vs {match.teamB}
            </h1>
          </div>

          <div className="text-right">
            {loading ? (
              <div className="h-9 w-28 rounded bg-slate-800 animate-pulse" />
            ) : (
              <div className="flex items-baseline justify-end gap-2">
                <span className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-white">
                  {scoreboard.runs}/{scoreboard.wickets}
                </span>
                <span className="text-sm sm:text-base font-semibold text-emerald-400 tabular-nums">
                  ({scoreboard.overs} ov)
                </span>
              </div>
            )}
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              CRR: <span className="text-slate-200 font-semibold">{scoreboard.runRate}</span>
              {' • '}
              Legal balls: <span className="text-slate-200 font-semibold">{scoreboard.legalBalls}</span>
            </p>
          </div>
        </div>

        {(latestBall || recentBalls.length > 0) && (
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            {latestBall && (
              <div className="flex flex-wrap items-center gap-4 text-slate-300">
                <span>
                  Batter: <strong className="text-white">{latestBall.batsman}</strong>
                </span>
                <span>
                  Bowler: <strong className="text-white">{latestBall.bowler}</strong>
                </span>
              </div>
            )}

            {recentBalls.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 mr-1">Recent:</span>
                {recentBalls.map((b) => (
                  <span
                    key={b.seq}
                    className={`inline-flex h-6 min-w-6 px-1.5 items-center justify-center rounded-full text-[11px] font-bold ${
                      b.isWicket
                        ? 'bg-red-600 text-white'
                        : b.batterRuns === 6
                          ? 'bg-emerald-600 text-white'
                          : b.batterRuns === 4
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-800 text-slate-200 border border-slate-700'
                    }`}
                  >
                    {b.isWicket ? 'W' : b.extraType && b.extraType !== 'NONE' ? b.extraType[0] : b.batterRuns}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
