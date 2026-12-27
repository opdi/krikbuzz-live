import { useCallback, useEffect, useRef } from 'react';
import { apiClient, ApiError } from '../api/client.js';
import { useMatchStore } from '../store/useMatchStore.js';

export default function LeaderboardPanel({ matchId }) {
  const balls = useMatchStore((s) => s.balls);
  const leaderboard = useMatchStore((s) => s.leaderboard);
  const loading = useMatchStore((s) => s.leaderboardLoading);
  const error = useMatchStore((s) => s.leaderboardError);

  const setLeaderboard = useMatchStore((s) => s.setLeaderboard);
  const setLoading = useMatchStore((s) => s.setLeaderboardLoading);
  const setError = useMatchStore((s) => s.setLeaderboardError);

  const lastCompletedOverKeyRef = useRef('');

  const fetchLeaderboard = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiClient.getLeaderboard(id);
      if (useMatchStore.getState().selectedMatchId !== id) return;
      setLeaderboard(data?.leaderboard ?? []);
    } catch (err) {
      if (useMatchStore.getState().selectedMatchId !== id) return;
      setError(err instanceof ApiError ? err.message : 'Unable to load leaderboard');
    } finally {
      if (useMatchStore.getState().selectedMatchId === id) {
        setLoading(false);
      }
    }
  }, [setError, setLeaderboard, setLoading]);

  useEffect(() => {
    lastCompletedOverKeyRef.current = '';
    if (matchId) {
      fetchLeaderboard(matchId);
    }
  }, [matchId, fetchLeaderboard]);

  // Refresh once whenever a 6th legal delivery completes an over or a wicket falls (potential innings end)
  useEffect(() => {
    if (!matchId || balls.length === 0) return;
    const latest = balls[balls.length - 1];
    const ballNum = latest.ball ?? latest.ballInOver;
    if ((latest.isLegal && ballNum === 6) || latest.isWicket) {
      const key = `${matchId}:${latest.innings}:${latest.over}:${latest.seq}`;
      if (lastCompletedOverKeyRef.current !== key) {
        lastCompletedOverKeyRef.current = key;
        fetchLeaderboard(matchId);
      }
    }
  }, [matchId, balls, fetchLeaderboard]);

  if (!matchId) return null;

  return (
    <section
      aria-label="Prediction leaderboard"
      aria-live="polite"
      className="rounded-xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
          Leaderboard
        </h2>
        <button
          type="button"
          onClick={() => fetchLeaderboard(matchId)}
          disabled={loading}
          className="text-xs text-emerald-400 hover:underline disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded px-1"
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-950/60 border border-red-800 p-2.5 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {loading && leaderboard.length === 0 ? (
        <p className="text-xs text-slate-400 py-3 text-center">Loading leaderboard...</p>
      ) : leaderboard.length === 0 ? (
        <p className="text-xs text-slate-400 py-3 text-center">
          No predictions yet for this match.
        </p>
      ) : (
        <ol className="divide-y divide-slate-800">
          {leaderboard.map((entry, idx) => (
            <li
              key={entry.userId}
              className="py-2.5 flex items-center justify-between gap-3 text-sm"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-semibold text-slate-300">
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-slate-100 truncate">{entry.name}</p>
                  {(entry.exactCount > 0 || entry.nearCount > 0) && (
                    <p className="text-[11px] text-slate-400">
                      {entry.exactCount} exact • {entry.nearCount} near
                    </p>
                  )}
                </div>
              </div>
              <span className="shrink-0 font-mono font-bold text-emerald-400">
                {entry.points} pts
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
