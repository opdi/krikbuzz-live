import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client.js';
import { useAuthStore } from '../store/useAuthStore.js';
import { useMatchStore } from '../store/useMatchStore.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Quiet over' },
  { id: '6-10', label: '6–10 runs', hint: 'Steady scoring' },
  { id: '11+', label: '11+ runs', hint: 'Big over' },
];

export function getPredictionTarget(match, balls, currentInnings) {
  if (!match || match.status === 'COMPLETED') {
    return { targetInnings: currentInnings, targetOver: 1, inningsEnded: true, matchEnded: true };
  }

  const inningsBalls = balls.filter((b) => b.innings === currentInnings);
  const legalCount = inningsBalls.filter((b) => b.isLegal).length;
  const wickets = inningsBalls.filter((b) => b.isWicket).length;
  const inningsEnded = legalCount >= 120 || wickets >= 10;

  if (inningsEnded) {
    if (currentInnings >= 2) {
      return { targetInnings: 2, targetOver: 1, inningsEnded: true, matchEnded: true };
    }
    return { targetInnings: 2, targetOver: 1, inningsEnded: true, matchEnded: false };
  }

  let maxStartedOver = 0;
  for (const b of inningsBalls) {
    if (b.over > maxStartedOver) maxStartedOver = b.over;
  }

  return {
    targetInnings: currentInnings,
    targetOver: maxStartedOver + 1,
    inningsEnded: false,
    matchEnded: false,
  };
}

function getOverState(balls, innings, over) {
  const overBalls = balls.filter((b) => b.innings === innings && b.over === over);
  if (overBalls.length === 0) return 'UPCOMING';
  const legalCount = overBalls.filter((b) => b.isLegal).length;
  if (legalCount >= 6) return 'COMPLETED';
  return 'IN_PROGRESS';
}

export default function PredictionPanel({ match, onPredicted }) {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);

  const balls = useMatchStore((s) => s.balls);
  const currentInnings = useMatchStore((s) => s.currentInnings);
  const submittedPredictions = useMatchStore((s) => s.submittedPredictions);
  const recordPrediction = useMatchStore((s) => s.recordPrediction);
  const setSubmittedPredictions = useMatchStore((s) => s.setSubmittedPredictions);
  const clearUserPredictions = useMatchStore((s) => s.clearUserPredictions);

  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const syncMyPredictions = useCallback(async (matchId, authToken) => {
    if (!matchId || !authToken) return;
    try {
      const data = await apiClient.getMyPredictions(matchId, authToken);
      if (useMatchStore.getState().selectedMatchId !== matchId) return;
      if (useMatchStore.getState() && useAuthStore.getState().token !== authToken) return;
      setSubmittedPredictions(data?.predictions ?? []);
    } catch {
      // Non-fatal: 401 is handled centrally by apiClient
    }
  }, [setSubmittedPredictions]);

  useEffect(() => {
    setError('');
    setSuccessMsg('');
    clearUserPredictions();
    if (!user || !token || !match?.id) {
      return;
    }
    syncMyPredictions(match.id, token);
  }, [user?.id, token, match?.id, clearUserPredictions, syncMyPredictions]);

  if (!match) return null;

  const { targetInnings, targetOver, inningsEnded, matchEnded } = getPredictionTarget(
    match,
    balls,
    currentInnings
  );

  const targetKey = `${targetInnings}:${targetOver}`;
  const targetPrediction = submittedPredictions[targetKey] ?? null;
  const targetOverState = getOverState(balls, targetInnings, targetOver);

  const isUnauthenticated = !user || !token;
  const isNonFan = Boolean(user && user.role !== 'fan');
  const isLocked = targetOverState !== 'UPCOMING';
  const isAlreadySubmitted = Boolean(targetPrediction);

  const isDisabled =
    matchEnded ||
    isUnauthenticated ||
    isNonFan ||
    isLocked ||
    isAlreadySubmitted ||
    submitting;

  const recentSubmissions = Object.values(submittedPredictions)
    .sort((a, b) => (b.innings - a.innings) || (b.over - a.over))
    .slice(0, 4);

  async function handleSubmit(e) {
    e.preventDefault();
    if (isDisabled) return;

    setError('');
    setSuccessMsg('');
    setSubmitting(true);

    try {
      const res = await apiClient.submitPrediction(
        match.id,
        { innings: targetInnings, over: targetOver, bucket: selectedBucket },
        token
      );
      recordPrediction(res.prediction);
      setSuccessMsg(`Prediction "${selectedBucket}" locked in for Innings ${targetInnings}, Over ${targetOver}.`);
      onPredicted?.();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.status === 409) {
          syncMyPredictions(match.id, token);
        }
      } else {
        setError('Unable to submit prediction. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Over predictions"
      className="rounded-xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Predict Next Over
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {matchEnded
              ? 'Match ended • Predictions closed'
              : inningsEnded
                ? `Innings ${currentInnings} ended • Next: Innings ${targetInnings}, Over ${targetOver}`
                : `Innings ${targetInnings} • Over ${targetOver} • 10 pts exact, 3 pts adjacent`}
          </p>
        </div>
        <span
          className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-medium ${
            matchEnded
              ? 'bg-slate-800 text-slate-400'
              : isAlreadySubmitted
                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                : isLocked
                  ? 'bg-amber-950 text-amber-300 border border-amber-800'
                  : 'bg-slate-800 text-slate-200'
          }`}
        >
          {matchEnded
            ? 'Match Ended'
            : isAlreadySubmitted
              ? 'Submitted'
              : isLocked
                ? 'Locked'
                : 'Open'}
        </span>
      </div>

      {isUnauthenticated && (
        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-300 flex items-center justify-between gap-2">
          <span>Log in as a fan to predict runs for Over {targetOver}.</span>
          <Link
            to="/login"
            className="shrink-0 rounded-md bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 font-medium text-white"
          >
            Log in
          </Link>
        </div>
      )}

      {isNonFan && (
        <p className="rounded-lg bg-amber-950/40 border border-amber-800/70 p-3 text-xs text-amber-200">
          Only fan accounts can submit over predictions.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-950/60 border border-red-800 p-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg bg-emerald-950/50 border border-emerald-800 p-3 text-xs text-emerald-200"
        >
          {successMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <fieldset disabled={isDisabled} className="space-y-2">
          <legend className="sr-only">
            Select run bucket for Innings {targetInnings} Over {targetOver}
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => {
              const active = selectedBucket === b.id;
              return (
                <label
                  key={b.id}
                  className={`cursor-pointer rounded-lg border p-2.5 text-center transition focus-within:ring-2 focus-within:ring-emerald-500 ${
                    active
                      ? 'bg-emerald-950/50 border-emerald-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  } ${isDisabled ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <input
                    type="radio"
                    name="prediction-bucket"
                    value={b.id}
                    checked={active}
                    onChange={() => setSelectedBucket(b.id)}
                    disabled={isDisabled}
                    className="sr-only"
                  />
                  <span className="block text-sm font-bold">{b.label}</span>
                  <span className="block text-[11px] text-slate-400">{b.hint}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={isDisabled}
          className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-sm font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          {submitting
            ? 'Submitting...'
            : isAlreadySubmitted
              ? `Predicted: ${targetPrediction.bucket}`
              : matchEnded
                ? 'Match Ended'
                : isLocked
                  ? 'Over Locked'
                  : `Submit Prediction (Inn ${targetInnings}, Over ${targetOver})`}
        </button>
      </form>

      {recentSubmissions.length > 0 && (
        <div className="pt-3 border-t border-slate-800 space-y-1.5">
          <p className="text-xs font-medium text-slate-400">Your Predictions</p>
          <ul className="space-y-1">
            {recentSubmissions.map((p) => {
              const st = getOverState(balls, p.innings, p.over);
              const statusLabel = p.isResolved
                ? `Resolved • +${p.pointsAwarded} pts`
                : st === 'COMPLETED'
                  ? 'Over completed • Check leaderboard'
                  : st === 'IN_PROGRESS'
                    ? 'Locked • Over in progress'
                    : 'Submitted • Upcoming';
              return (
                <li
                  key={`${p.innings}:${p.over}`}
                  className="flex items-center justify-between text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5"
                >
                  <span className="text-slate-200 font-medium">
                    Inn {p.innings}, Over {p.over}: <span className="text-emerald-400">{p.bucket}</span>
                  </span>
                  <span className="text-slate-400">{statusLabel}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
