import { Link } from 'react-router-dom';

const STATUS_CONFIG = {
  connected: {
    label: 'Live',
    dotClass: 'bg-emerald-400',
    badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-800',
  },
  connecting: {
    label: 'Connecting',
    dotClass: 'bg-amber-400',
    badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-800',
  },
  disconnected: {
    label: 'Reconnecting',
    dotClass: 'bg-slate-400',
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
  },
  error: {
    label: 'Connection Error',
    dotClass: 'bg-red-400',
    badgeClass: 'bg-red-950/80 text-red-300 border-red-800',
  },
};

export default function MatchHeader({ wsStatus, user, onLogout }) {
  const status = STATUS_CONFIG[wsStatus] ?? STATUS_CONFIG.disconnected;

  return (
    <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
      <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 font-bold text-white text-sm">
            KB
          </span>
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-100">
              KRikbuzz Live
            </h1>
            <p className="text-xs text-slate-400">Real-Time Match Centre</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${status.badgeClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${status.dotClass}`} />
            {status.label}
          </span>

          {user ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-300 truncate max-w-[140px] sm:max-w-none">
                {user.name} <span className="text-xs text-slate-400">({user.role})</span>
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                Log out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm">
              <Link
                to="/login"
                className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
