import { useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import AuthForm from './components/AuthForm.jsx';
import MatchHeader from './components/MatchHeader.jsx';
import ScoreboardCard from './components/ScoreboardCard.jsx';
import BallFeed from './components/BallFeed.jsx';
import ScorecardPanel from './components/ScorecardPanel.jsx';
import StatsPanel from './components/StatsPanel.jsx';
import PredictionPanel from './components/PredictionPanel.jsx';
import LeaderboardPanel from './components/LeaderboardPanel.jsx';
import FanChatPanel from './components/FanChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import { useAuthStore } from './store/useAuthStore.js';
import { useMatchStore } from './store/useMatchStore.js';
import { useMatchSocket } from './ws/useMatchSocket.js';

const MATCH_TABS = [
  { id: 'commentary', label: 'Commentary' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'stats', label: 'Stats' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ask', label: 'Ask the Match' },
];

function MatchTicker({ matches, selectedMatchId, onSelect }) {
  const navigate = useNavigate();
  if (!matches || matches.length === 0) return null;

  return (
    <div className="bg-slate-900 border-b border-slate-800 text-white">
      <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <span className="shrink-0 text-[11px] font-bold uppercase tracking-wider text-emerald-400 mr-1">
          Matches
        </span>
        {matches.map((m) => {
          const isActive = m.id === selectedMatchId;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onSelect(m.id);
                navigate(`/match/${m.id}`);
              }}
              className={`shrink-0 rounded-md px-3 py-1 text-xs font-medium border transition-colors ${
                isActive
                  ? 'bg-emerald-700 border-emerald-500 text-white'
                  : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="font-semibold">{m.teamA} vs {m.teamB}</span>
              <span className="ml-1.5 text-[10px] uppercase text-emerald-300">{m.status || 'LIVE'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HomePage() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const matches = useMatchStore((s) => s.matches);
  const selectedMatchId = useMatchStore((s) => s.selectedMatchId);
  const scoreboard = useMatchStore((s) => s.scoreboard);
  const currentInnings = useMatchStore((s) => s.currentInnings);
  const wsStatus = useMatchStore((s) => s.wsStatus);
  const loading = useMatchStore((s) => s.loading);
  const error = useMatchStore((s) => s.error);
  const { switchMatch } = useMatchSocket();

  const featuredMatch = matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? null;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      <MatchHeader wsStatus={wsStatus} user={user} onLogout={logout} selectedMatchId={selectedMatchId} />
      <MatchTicker matches={matches} selectedMatchId={selectedMatchId} onSelect={switchMatch} />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading && matches.length === 0 ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-40 rounded-xl bg-white border border-slate-200" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-28 rounded-xl bg-white border border-slate-200" />
              <div className="h-28 rounded-xl bg-white border border-slate-200" />
            </div>
          </div>
        ) : !loading && matches.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
            {error ? 'Unable to load matches. Please check that the server is running.' : 'No matches available right now.'}
          </div>
        ) : (
          <>
            {featuredMatch && (
              <section aria-label="Featured live match" className="rounded-xl bg-slate-900 text-white p-5 sm:p-6 shadow-md border border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      Featured • {featuredMatch.status || 'LIVE'}
                    </span>
                    <h1 className="text-xl sm:text-2xl font-extrabold mt-2">
                      {featuredMatch.teamA} vs {featuredMatch.teamB}
                    </h1>
                    <p className="text-sm text-slate-300 mt-1">
                      {featuredMatch.title || `Innings ${currentInnings}`}
                    </p>
                  </div>

                  <div className="sm:text-right">
                    <p className="text-3xl font-extrabold tabular-nums">
                      {scoreboard.runs}/{scoreboard.wickets}{' '}
                      <span className="text-base font-semibold text-emerald-400">({scoreboard.overs} ov)</span>
                    </p>
                    <p className="text-xs text-slate-400 mt-1">CRR: {scoreboard.runRate}</p>
                    <Link
                      to={`/match/${featuredMatch.id}`}
                      className="mt-3 inline-flex items-center justify-center rounded-lg bg-[#009270] hover:bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
                    >
                      Open Match Centre →
                    </Link>
                  </div>
                </div>
              </section>
            )}

            <section aria-label="Available matches" className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                Live & Available Matches
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {matches.map((m) => (
                  <Link
                    key={m.id}
                    to={`/match/${m.id}`}
                    onClick={() => switchMatch(m.id)}
                    className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm hover:border-emerald-500 hover:shadow transition-all flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          {m.status || 'LIVE'}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">{m.id}</span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-2">
                        {m.teamA} vs {m.teamB}
                      </h3>
                      {m.title && <p className="text-xs text-slate-500 mt-0.5">{m.title}</p>}
                    </div>
                    <span className="text-xs font-semibold text-[#009270]">
                      View Live Scoreboard & Commentary →
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function MatchCentrePage() {
  const { id: routeMatchId } = useParams();
  const [activeTab, setActiveTab] = useState('commentary');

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
  const effectiveMatchId = routeMatchId || selectedMatchId;
  const activeMatch = matches.find((m) => m.id === effectiveMatchId) ?? matches.find((m) => m.id === selectedMatchId) ?? null;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      <MatchHeader wsStatus={wsStatus} user={user} onLogout={logout} selectedMatchId={effectiveMatchId} />
      <MatchTicker matches={matches} selectedMatchId={effectiveMatchId} onSelect={switchMatch} />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-5 space-y-5">
        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {wsStatus === 'error' && !error && (
          <div role="status" className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs sm:text-sm text-amber-800">
            Live stream connection interrupted. Attempting to reconnect automatically...
          </div>
        )}

        {loading && matches.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
            Loading matches...
          </div>
        ) : !loading && matches.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
            {error ? 'Unable to load matches. Please check that the server is running and refresh the page.' : 'No matches available right now.'}
          </div>
        ) : (
          <>
            <ScoreboardCard
              match={activeMatch}
              scoreboard={scoreboard}
              currentInnings={currentInnings}
              loading={loading && balls.length === 0}
              balls={balls}
            />

            <div className="border-b border-slate-200 bg-white rounded-t-xl px-2 sm:px-4 shadow-sm">
              <div role="tablist" aria-label="Match centre sections" className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {MATCH_TABS.map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={selected}
                      onClick={() => setActiveTab(tab.id)}
                      className={`shrink-0 px-3.5 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                        selected
                          ? 'border-[#009270] text-[#009270]'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-8">
                {activeTab === 'commentary' && <BallFeed balls={balls} loading={loading && balls.length === 0} />}
                {activeTab === 'scorecard' && <ScorecardPanel balls={balls} currentInnings={currentInnings} />}
                {activeTab === 'stats' && <StatsPanel balls={balls} />}
                {activeTab === 'predictions' && <PredictionPanel match={activeMatch} />}
                {activeTab === 'leaderboard' && <LeaderboardPanel matchId={effectiveMatchId} />}
                {activeTab === 'chat' && <FanChatPanel matchId={effectiveMatchId} />}
                {activeTab === 'ask' && <AskMatchPanel matchId={effectiveMatchId} />}
              </div>

              <aside className="lg:col-span-4 space-y-5">
                {activeTab !== 'predictions' && <PredictionPanel match={activeMatch} />}
                {activeTab !== 'leaderboard' && <LeaderboardPanel matchId={effectiveMatchId} />}
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function App() {
  const user = useAuthStore((s) => s.user);

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/match" element={<MatchCentrePage />} />
      <Route path="/match/:id" element={<MatchCentrePage />} />
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthForm mode="login" />} />
      <Route path="/signup" element={user ? <Navigate to="/" replace /> : <AuthForm mode="signup" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
