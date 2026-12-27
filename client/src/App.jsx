import { Navigate, Route, Routes } from 'react-router-dom';
import AuthForm from './components/AuthForm.jsx';
import MatchHeader from './components/MatchHeader.jsx';
import MatchSelector from './components/MatchSelector.jsx';
import ScoreboardCard from './components/ScoreboardCard.jsx';
import BallFeed from './components/BallFeed.jsx';
import PredictionPanel from './components/PredictionPanel.jsx';
import LeaderboardPanel from './components/LeaderboardPanel.jsx';
import FanChatPanel from './components/FanChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import { useAuthStore } from './store/useAuthStore.js';
import { useMatchStore } from './store/useMatchStore.js';
import { useMatchSocket } from './ws/useMatchSocket.js';

function MatchCentrePage() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const matches = useMatchStore((s) => s.matches);
  const selectedMatchId = useMatchStore((s) => s.selectedMatchId);
  const currentInnings = useMatchStore((s) => s.currentInnings);
  const balls = useMatchStore((s) => s.balls);
  const scoreboard = useMatchStore((s) => s.scoreboard);
  const wsStatus = useMatchStore((s) => s.wsStatus);
  const loading = useMatchStore((s) => s.loading);
  const error = useMatchStore((s) => s.error);

  const { switchMatch } = useMatchSocket();
  const activeMatch = matches.find((m) => m.id === selectedMatchId) ?? null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <MatchHeader wsStatus={wsStatus} user={user} onLogout={logout} />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-5 space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-950/60 border border-red-800 px-4 py-3 text-sm text-red-200"
          >
            {error}
          </div>
        )}

        {wsStatus === 'error' && !error && (
          <div
            role="status"
            className="rounded-xl bg-amber-950/50 border border-amber-800 px-4 py-2.5 text-xs sm:text-sm text-amber-200"
          >
            Live stream connection interrupted. Attempting to reconnect automatically...
          </div>
        )}

        {loading && matches.length === 0 ? (
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-8 text-center text-sm text-slate-400">
            Loading matches...
          </div>
        ) : !loading && matches.length === 0 && error ? (
          <div className="rounded-xl bg-slate-900 border border-red-900/60 p-8 text-center text-sm text-red-300">
            Unable to load matches. Please check that the server is running and refresh the page.
          </div>
        ) : !loading && matches.length === 0 ? (
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-8 text-center text-sm text-slate-400">
            No matches available right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-5">
              <ScoreboardCard
                match={activeMatch}
                scoreboard={scoreboard}
                currentInnings={currentInnings}
                loading={loading && balls.length === 0}
              />
              <MatchSelector
                matches={matches}
                selectedMatchId={selectedMatchId}
                onSelect={switchMatch}
                disabled={loading}
              />
              <PredictionPanel match={activeMatch} />
              <LeaderboardPanel matchId={selectedMatchId} />
            </div>

            <div className="lg:col-span-7 space-y-5">
              <BallFeed balls={balls} loading={loading && balls.length === 0} />
              <AskMatchPanel matchId={selectedMatchId} />
              <FanChatPanel matchId={selectedMatchId} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function App() {
  const user = useAuthStore((s) => s.user);

  return (
    <Routes>
      <Route path="/" element={<MatchCentrePage />} />
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthForm mode="login" />} />
      <Route path="/signup" element={user ? <Navigate to="/" replace /> : <AuthForm mode="signup" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
