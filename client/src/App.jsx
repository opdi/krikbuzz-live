import { useEffect, useRef, useState } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';
const WS_BASE = import.meta.env.VITE_WS_BASE_URL || 'ws://localhost:4000';

export default function App() {
  const [matches, setMatches] = useState([]);
  const [balls, setBalls] = useState([]);
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [error, setError] = useState('');
  const lastSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    let ws;

    async function init() {
      try {
        const res = await fetch(`${API_BASE}/api/matches`);
        if (!res.ok) throw new Error(`Matches failed: ${res.status}`);
        const data = await res.json();
        if (!active) return;
        setMatches(data.matches ?? []);

        const ballsRes = await fetch(`${API_BASE}/api/matches/demo/balls?since=0`);
        if (ballsRes.ok) {
          const ballsData = await ballsRes.json();
          if (!active) return;
          const initialBalls = ballsData.balls ?? [];
          setBalls(initialBalls);
          if (initialBalls.length > 0) {
            lastSeqRef.current = initialBalls[initialBalls.length - 1].seq;
          }
        }

        ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${lastSeqRef.current}`);
        ws.onopen = () => active && setWsStatus('connected');
        ws.onclose = () => active && setWsStatus('disconnected');
        ws.onerror = () => active && setWsStatus('error');
        ws.onmessage = (event) => {
          if (!active) return;
          const msg = JSON.parse(event.data);
          if (msg.type === 'ball') {
            setBalls((prev) => {
              if (prev.some((b) => b.seq === msg.seq)) return prev;
              lastSeqRef.current = Math.max(lastSeqRef.current, msg.seq);
              return [...prev, msg];
            });
          }
        };
      } catch (err) {
        if (active) setError(err.message);
      }
    }

    init();
    return () => {
      active = false;
      if (ws) ws.close();
    };
  }, []);

  const demoMatch = matches.find((m) => m.id === 'demo');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold">KRikbuzz Live</h1>
            <p className="text-sm text-slate-400">Milestone 3 — Live Match &amp; WS Verification</p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-medium bg-slate-800 text-slate-200">
            WS: {wsStatus}
          </span>
        </header>

        {error && (
          <div className="p-3 rounded bg-red-950/60 border border-red-800 text-red-200 text-sm">
            {error}
          </div>
        )}

        {demoMatch && (
          <section className="p-4 rounded-lg bg-slate-900 border border-slate-800">
            <h2 className="font-semibold text-lg">{demoMatch.title}</h2>
            <p className="text-sm text-slate-400">
              {demoMatch.teamA} vs {demoMatch.teamB} • Status: {demoMatch.status}
            </p>
            {demoMatch.scoreboard && (
              <p className="mt-2 text-xl font-mono">
                {demoMatch.scoreboard.runs}/{demoMatch.scoreboard.wickets} ({demoMatch.scoreboard.overs} ov, RR {demoMatch.scoreboard.runRate})
              </p>
            )}
          </section>
        )}

        <section className="space-y-2">
          <h3 className="font-semibold text-sm uppercase tracking-wider text-slate-400">
            Live Balls ({balls.length})
          </h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {[...balls].reverse().map((b) => (
              <div
                key={b.seq}
                className="p-3 rounded bg-slate-900 border border-slate-800 flex items-center justify-between text-sm"
              >
                <span className="font-mono text-slate-400">
                  #{b.seq} • {b.over}.{b.ball}
                </span>
                <span>
                  {b.bowler} to {b.batsman} — {b.totalRuns} run(s)
                  {b.extraType !== 'NONE' ? ` (${b.extraType})` : ''}
                  {b.isWicket ? ' • WICKET!' : ''}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
