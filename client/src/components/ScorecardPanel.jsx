import { useState } from 'react';
import { computeScoreboard } from '../store/useMatchStore.js';

function buildInningsStats(balls, innings) {
  const innBalls = balls.filter((b) => b.innings === innings);
  const batters = new Map();
  const bowlers = new Map();
  const extras = { total: 0, wide: 0, noBall: 0, bye: 0, legBye: 0 };

  for (const b of innBalls) {
    extras.total += b.extras ?? 0;
    if (b.extraType === 'WIDE') extras.wide += b.extras ?? 0;
    else if (b.extraType === 'NO_BALL') extras.noBall += b.extras ?? 0;
    else if (b.extraType === 'BYE') extras.bye += b.extras ?? 0;
    else if (b.extraType === 'LEG_BYE') extras.legBye += b.extras ?? 0;

    if (b.batsman) {
      let bat = batters.get(b.batsman);
      if (!bat) {
        bat = { name: b.batsman, runs: 0, balls: 0, fours: 0, sixes: 0 };
        batters.set(b.batsman, bat);
      }
      bat.runs += b.batterRuns ?? 0;
      if (b.extraType !== 'WIDE') bat.balls += 1;
      if (b.batterRuns === 4) bat.fours += 1;
      if (b.batterRuns === 6) bat.sixes += 1;
    }

    if (b.bowler) {
      let bowl = bowlers.get(b.bowler);
      if (!bowl) {
        bowl = { name: b.bowler, legalBalls: 0, runs: 0, wickets: 0 };
        bowlers.set(b.bowler, bowl);
      }
      if (b.isLegal) bowl.legalBalls += 1;
      if (b.extraType !== 'BYE' && b.extraType !== 'LEG_BYE') {
        bowl.runs += b.totalRuns ?? 0;
      }
      if (b.isWicket && b.wicketType !== 'RUN_OUT') {
        bowl.wickets += 1;
      }
    }
  }

  return {
    scoreboard: computeScoreboard(balls, innings),
    batters: Array.from(batters.values()),
    bowlers: Array.from(bowlers.values()),
    extras,
  };
}

export default function ScorecardPanel({ balls, currentInnings }) {
  const inningsList = [...new Set(balls.map((b) => b.innings))].sort((a, b) => a - b);
  const [selectedInnings, setSelectedInnings] = useState(null);
  const activeInnings = selectedInnings && inningsList.includes(selectedInnings)
    ? selectedInnings
    : currentInnings ?? inningsList[inningsList.length - 1] ?? 1;

  if (balls.length === 0) {
    return (
      <section className="rounded-xl bg-white border border-slate-200 shadow-sm p-6 text-center text-sm text-slate-500">
        No deliveries recorded yet. Scorecard will appear once play begins.
      </section>
    );
  }

  const { scoreboard, batters, bowlers, extras } = buildInningsStats(balls, activeInnings);

  return (
    <section aria-label="Match Scorecard" className="space-y-4">
      {inningsList.length > 1 && (
        <div className="flex items-center gap-2">
          {inningsList.map((inn) => (
            <button
              key={inn}
              type="button"
              onClick={() => setSelectedInnings(inn)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                inn === activeInnings
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Innings {inn}
            </button>
          ))}
        </div>
      )}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-slate-800 text-white px-4 py-2.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
          <span>Innings {activeInnings} Batting</span>
          <span className="font-mono">
            {scoreboard.runs}/{scoreboard.wickets} ({scoreboard.overs} ov)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Batter</th>
                <th className="py-2.5 px-3 font-semibold text-right">R</th>
                <th className="py-2.5 px-3 font-semibold text-right">B</th>
                <th className="py-2.5 px-3 font-semibold text-right">4s</th>
                <th className="py-2.5 px-3 font-semibold text-right">6s</th>
                <th className="py-2.5 px-4 font-semibold text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batters.map((b) => {
                const sr = b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={b.name} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{b.name}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">{b.runs}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{b.balls}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{b.fours}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{b.sixes}</td>
                    <td className="py-2.5 px-4 text-right text-slate-600 tabular-nums">{sr}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            <strong className="text-slate-800">Extras:</strong> {extras.total} (wd {extras.wide}, nb {extras.noBall}, b {extras.bye}, lb {extras.legBye})
          </span>
          <span className="font-semibold text-slate-900">
            Total: {scoreboard.runs}/{scoreboard.wickets} ({scoreboard.overs} Overs, RR {scoreboard.runRate})
          </span>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-slate-800 text-white px-4 py-2.5 text-xs font-semibold uppercase tracking-wider">
          Innings {activeInnings} Bowling
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Bowler</th>
                <th className="py-2.5 px-3 font-semibold text-right">O</th>
                <th className="py-2.5 px-3 font-semibold text-right">R</th>
                <th className="py-2.5 px-3 font-semibold text-right">W</th>
                <th className="py-2.5 px-4 font-semibold text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bowlers.map((bw) => {
                const oversStr = `${Math.floor(bw.legalBalls / 6)}.${bw.legalBalls % 6}`;
                const econ = bw.legalBalls > 0 ? ((bw.runs * 6) / bw.legalBalls).toFixed(2) : '0.00';
                return (
                  <tr key={bw.name} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{bw.name}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{oversStr}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{bw.runs}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">{bw.wickets}</td>
                    <td className="py-2.5 px-4 text-right text-slate-600 tabular-nums">{econ}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
