export default function ScoreboardCard({ match, scoreboard, currentInnings, loading }) {
  if (!match) return null;

  const battingTeam = currentInnings === 2 ? match.teamB : match.teamA;
  const bowlingTeam = currentInnings === 2 ? match.teamA : match.teamB;

  return (
    <section
      aria-label="Live scoreboard"
      aria-live="polite"
      className="rounded-xl bg-gradient-to-br from-slate-900 to-slate-900/70 border border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
            Innings {currentInnings}
          </p>
          <h2 className="mt-0.5 text-lg sm:text-xl font-bold text-slate-100 truncate">
            {match.title}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Batting: <span className="text-slate-200 font-medium">{battingTeam}</span> • Bowling:{' '}
            <span className="text-slate-300">{bowlingTeam}</span>
          </p>
        </div>

        <span
          className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold uppercase ${
            match.status === 'LIVE'
              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
              : 'bg-slate-800 text-slate-300 border border-slate-700'
          }`}
        >
          {match.status}
        </span>
      </div>

      {loading ? (
        <div className="py-3 text-sm text-slate-400">Syncing scoreboard...</div>
      ) : scoreboard ? (
        <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-800">
          <div>
            <p className="text-xs text-slate-400">Score</p>
            <p className="text-2xl sm:text-3xl font-bold font-mono text-white">
              {scoreboard.runs}/{scoreboard.wickets}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Overs</p>
            <p className="text-xl sm:text-2xl font-semibold font-mono text-slate-200">
              {scoreboard.overs}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Run Rate</p>
            <p className="text-xl sm:text-2xl font-semibold font-mono text-emerald-400">
              {scoreboard.runRate}
            </p>
          </div>
        </div>
      ) : (
        <div className="py-3 text-sm text-slate-400">Scoreboard unavailable</div>
      )}
    </section>
  );
}
