import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client.js';
import { useAuthStore } from '../store/useAuthStore.js';
import { useMatchStore } from '../store/useMatchStore.js';

const MAX_QUESTION_LENGTH = 300;

export default function AskMatchPanel({ matchId }) {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestSeqRef = useRef(0);

  useEffect(() => {
    requestSeqRef.current += 1;
    setQuestion('');
    setAnswer('');
    setError('');
    setLoading(false);
  }, [matchId, user?.id, token]);

  if (!matchId) return null;

  const isUnauthenticated = !user || !token;
  const trimmed = question.trim();
  const isDisabled = isUnauthenticated || loading;

  async function handleSubmit(e) {
    e.preventDefault();
    if (isDisabled) return;

    if (!trimmed) {
      setError('Please enter a question about the match.');
      return;
    }
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      setError(`Question must be at most ${MAX_QUESTION_LENGTH} characters.`);
      return;
    }

    const reqId = ++requestSeqRef.current;
    const activeMatchId = matchId;
    const activeToken = token;

    setError('');
    setAnswer('');
    setLoading(true);

    try {
      const res = await apiClient.askMatch(activeMatchId, trimmed, activeToken);
      if (
        requestSeqRef.current !== reqId ||
        useMatchStore.getState().selectedMatchId !== activeMatchId ||
        useAuthStore.getState().token !== activeToken
      ) {
        return;
      }

      setAnswer(res?.answer ?? '');
    } catch (err) {
      if (
        requestSeqRef.current !== reqId ||
        useMatchStore.getState().selectedMatchId !== activeMatchId ||
        useAuthStore.getState().token !== activeToken
      ) {
        return;
      }
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Session expired. Please log in again to ask the match.');
        } else if (err.status === 503) {
          setError('Ask the Match AI service is temporarily unavailable.');
        } else {
          setError(err.message || 'Unable to answer question.');
        }
      } else {
        setError('Network error. Unable to reach Ask the Match.');
      }
    } finally {
      if (requestSeqRef.current === reqId) {
        setLoading(false);
      }
    }
  }

  return (
    <section
      aria-label="Ask the Match"
      className="rounded-xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-3"
    >
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
          Ask the Match
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Answers are grounded strictly in stored match deliveries.
        </p>
      </div>

      {isUnauthenticated && (
        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-300 flex items-center justify-between gap-2">
          <span>Log in to ask AI questions about this match.</span>
          <Link
            to="/login"
            className="shrink-0 rounded-md bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 font-medium text-white"
          >
            Log in
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2" noValidate>
        <div className="flex items-center justify-between">
          <label htmlFor="ask-match-input" className="text-xs font-medium text-slate-300">
            Your question
          </label>
          <span className="text-[11px] text-slate-500">
            {question.length}/{MAX_QUESTION_LENGTH}
          </span>
        </div>

        <div className="flex gap-2">
          <input
            id="ask-match-input"
            type="text"
            maxLength={MAX_QUESTION_LENGTH}
            disabled={isDisabled}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={
              isUnauthenticated ? 'Log in to ask...' : 'e.g. How many runs in over 1?'
            }
            className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={isDisabled}
            className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-sm font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {loading ? 'Asking...' : 'Ask'}
          </button>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-950/60 border border-red-800 p-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {loading && (
        <p aria-live="polite" className="text-xs text-slate-400">
          Checking stored match data...
        </p>
      )}

      {answer && !loading && (
        <div
          aria-live="polite"
          className="rounded-lg bg-slate-950 border border-emerald-900/60 p-3 text-sm text-slate-100 leading-relaxed"
        >
          {answer}
        </div>
      )}
    </section>
  );
}
