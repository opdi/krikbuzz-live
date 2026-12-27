import { Link, useLocation } from 'react-router-dom';

const WS_BADGE = {
  connected: { label: 'LIVE', dot: 'bg-emerald-400', text: 'text-emerald-100 bg-emerald-900/60 border-emerald-700' },
  connecting: { label: 'Connecting', dot: 'bg-amber-400', text: 'text-amber-100 bg-amber-900/60 border-amber-700' },
  reconnecting: { label: 'Reconnecting', dot: 'bg-amber-400', text: 'text-amber-100 bg-amber-900/60 border-amber-700' },
  disconnected: { label: 'Offline', dot: 'bg-slate-400', text: 'text-slate-200 bg-slate-800 border-slate-700' },
  error: { label: 'Stream Error', dot: 'bg-red-400', text: 'text-red-100 bg-red-900/60 border-red-700' },
};

export default function MatchHeader({ wsStatus, user, onLogout, selectedMatchId }) {
  const badge = WS_BADGE[wsStatus] ?? WS_BADGE.disconnected;
  const location = useLocation();
  const matchPath = selectedMatchId ? `/match/${selectedMatchId}` : '/match';

  return (
    <header className="sticky top-0 z-30 bg-[#009270] text-white shadow-md">
      <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-6 min-w-0">
          <Link to="/" className="flex items-center gap-2 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#009270] font-black text-sm shadow-sm">
              KL
            </span>
            <span className="font-extrabold text-base sm:text-lg tracking-tight">
              Krikbuzz <span className="font-normal text-emerald-100">Live</span>
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden md:flex items-center gap-1 text-sm font-medium">
            <Link
              to="/"
              className={`px-3 py-1.5 rounded-md transition-colors ${
                location.pathname === '/' ? 'bg-white/20 text-white' : 'text-emerald-50 hover:bg-white/10'
              }`}
            >
              Home
            </Link>
            <Link
              to={matchPath}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                location.pathname.startsWith('/match') ? 'bg-white/20 text-white' : 'text-emerald-50 hover:bg-white/10'
              }`}
            >
              Match Centre
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.text}`}
          >
            <span className={`h-2 w-2 rounded-full ${badge.dot}`} />
            {badge.label}
          </span>

          {user ? (
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-xs font-medium text-emerald-50">
                {user.name}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="rounded-md bg-slate-900/30 hover:bg-slate-900/50 border border-white/20 px-2.5 py-1 text-xs font-semibold text-white transition-colors"
              >
                Logout
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Link
                to="/login"
                className="rounded-md bg-white/15 hover:bg-white/25 px-2.5 py-1 text-xs font-semibold text-white transition-colors"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-md bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white transition-colors"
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
