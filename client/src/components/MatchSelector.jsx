export default function MatchSelector({ matches, selectedMatchId, onSelect, disabled }) {
  if (!matches.length) return null;

  return (
    <section aria-label="Match selector" className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Matches
        </h2>
        <span className="text-xs text-slate-500">{matches.length} available</span>
      </div>

      <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
        {matches.map((m) => {
          const isSelected = m.id === selectedMatchId;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => {
                if (!isSelected) onSelect(m.id);
              }}
              className={`w-full text-left rounded-xl p-3 border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                isSelected
                  ? 'bg-emerald-950/40 border-emerald-600 text-slate-100'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900/80'
              } disabled:opacity-60`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm truncate">{m.title}</span>
                <span
                  className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                    m.status === 'LIVE'
                      ? 'bg-emerald-900/80 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {m.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {m.teamA} vs {m.teamB}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
