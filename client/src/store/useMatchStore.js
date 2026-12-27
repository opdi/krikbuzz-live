import { create } from 'zustand';

const MAX_PENDING_COMMENTARY = 200;

/**
 * Compute scoreboard using the exact same legal-delivery rules as the backend
 * (server/src/services/matchService.js).
 */
export function computeScoreboard(balls, innings = 1) {
  const inningsBalls = balls.filter((b) => b.innings === innings);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const b of inningsBalls) {
    runs += b.totalRuns ?? (b.batterRuns + b.extras);
    if (b.isWicket) wickets += 1;
    if (b.isLegal) legalBalls += 1;
  }

  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;
  const overs = `${completedOvers}.${remainingBalls}`;
  const runRate = legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;

  return {
    innings,
    runs,
    wickets,
    legalBalls,
    overs,
    runRate,
  };
}

function mergeBalls(existingBalls, incomingBalls, pendingCommentary) {
  const bySeq = new Map();
  for (const b of existingBalls) {
    bySeq.set(b.seq, b);
  }

  const nextPending = { ...pendingCommentary };
  for (const raw of incomingBalls) {
    if (typeof raw?.seq !== 'number') continue;
    const prev = bySeq.get(raw.seq);
    const pendingText = nextPending[raw.seq];
    if (pendingText !== undefined) {
      delete nextPending[raw.seq];
    }

    const commentary = raw.commentary ?? prev?.commentary ?? pendingText ?? null;
    bySeq.set(raw.seq, prev ? { ...prev, ...raw, commentary } : { ...raw, commentary });
  }

  const sorted = Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);

  // Advance lastSeq only through contiguous sequences starting from 1
  // so a missing sequence is never skipped on reconnect.
  let contiguousSeq = 0;
  while (bySeq.has(contiguousSeq + 1)) {
    contiguousSeq += 1;
  }

  return { balls: sorted, lastSeq: contiguousSeq, pendingCommentary: nextPending };
}

function setBoundedPending(pendingCommentary, ballSeq, text) {
  const next = { ...pendingCommentary, [ballSeq]: text };
  const keys = Object.keys(next);
  if (keys.length > MAX_PENDING_COMMENTARY) {
    delete next[keys[0]];
  }
  return next;
}

export const useMatchStore = create((set, get) => ({
  matches: [],
  selectedMatchId: null,
  currentInnings: 1,
  balls: [],
  lastSeq: 0,
  scoreboard: null,
  chatMessages: [],
  pendingCommentary: {},
  submittedPredictions: {},
  leaderboard: [],
  leaderboardLoading: false,
  leaderboardError: '',
  wsStatus: 'disconnected',
  loading: false,
  error: '',

  setMatches(matches) {
    const current = get().selectedMatchId;
    const hasCurrent = current && matches.some((m) => m.id === current);
    const defaultMatch = matches.find((m) => m.id === 'demo') ?? matches[0] ?? null;
    const selectedMatchId = hasCurrent ? current : (defaultMatch?.id ?? null);
    const selectedMatch = matches.find((m) => m.id === selectedMatchId) ?? null;

    set((state) => ({
      matches,
      selectedMatchId,
      currentInnings: state.balls.length > 0
        ? state.currentInnings
        : (selectedMatch?.currentInnings ?? 1),
      scoreboard: state.balls.length > 0
        ? state.scoreboard
        : (selectedMatch?.scoreboard ?? null),
    }));
  },

  selectMatch(matchId) {
    const match = get().matches.find((m) => m.id === matchId) ?? null;
    set({
      selectedMatchId: matchId,
      currentInnings: match?.currentInnings ?? 1,
      balls: [],
      lastSeq: 0,
      scoreboard: match?.scoreboard ?? null,
      chatMessages: [],
      pendingCommentary: {},
      submittedPredictions: {},
      leaderboard: [],
      leaderboardLoading: false,
      leaderboardError: '',
      wsStatus: 'disconnected',
      error: '',
    });
  },

  setLoading(loading) {
    set({ loading });
  },

  setError(error) {
    set({ error });
  },

  setWsStatus(wsStatus) {
    set({ wsStatus });
  },

  recordPrediction(prediction) {
    if (!prediction) return;
    const key = `${prediction.innings}:${prediction.over}`;
    set((state) => ({
      submittedPredictions: {
        ...state.submittedPredictions,
        [key]: prediction,
      },
    }));
  },

  setSubmittedPredictions(predictions) {
    const map = {};
    if (Array.isArray(predictions)) {
      for (const p of predictions) {
        if (p && typeof p.innings === 'number' && typeof p.over === 'number') {
          map[`${p.innings}:${p.over}`] = p;
        }
      }
    }
    set({ submittedPredictions: map });
  },

  clearUserPredictions() {
    set({ submittedPredictions: {} });
  },

  setLeaderboard(leaderboard) {
    set({ leaderboard: Array.isArray(leaderboard) ? leaderboard : [] });
  },

  setLeaderboardLoading(leaderboardLoading) {
    set({ leaderboardLoading });
  },

  setLeaderboardError(leaderboardError) {
    set({ leaderboardError });
  },

  appendChatMessage(matchId, msg) {
    if (!msg?.id || get().selectedMatchId !== matchId) return;
    if (msg.matchId && msg.matchId !== matchId) return;
    set((state) => {
      if (state.chatMessages.some((c) => c.id === msg.id)) {
        return state;
      }
      return {
        chatMessages: [...state.chatMessages, msg].slice(-100),
      };
    });
  },

  setInitialBalls(matchId, incomingBalls) {
    if (get().selectedMatchId !== matchId) return;

    set((state) => {
      const match = state.matches.find((m) => m.id === matchId);
      const { balls, lastSeq, pendingCommentary } = mergeBalls(
        state.balls,
        incomingBalls,
        state.pendingCommentary
      );
      const activeInnings = balls.length > 0
        ? (balls[balls.length - 1].innings ?? 1)
        : (match?.currentInnings ?? 1);
      const scoreboard = balls.length > 0
        ? computeScoreboard(balls, activeInnings)
        : (match?.scoreboard ?? state.scoreboard);

      return {
        balls,
        lastSeq,
        pendingCommentary,
        currentInnings: activeInnings,
        scoreboard,
      };
    });
  },

  applyWsEvent(matchId, msg) {
    if (!msg || get().selectedMatchId !== matchId) return;
    if (msg.matchId && msg.matchId !== matchId) return;

    if (msg.type === 'ball') {
      if (typeof msg.seq !== 'number') return;
      set((state) => {
        if (state.balls.some((b) => b.seq === msg.seq)) {
          return state;
        }
        const match = state.matches.find((m) => m.id === matchId);
        const { balls, lastSeq, pendingCommentary } = mergeBalls(
          state.balls,
          [msg],
          state.pendingCommentary
        );
        const activeInnings = balls.length > 0
          ? (balls[balls.length - 1].innings ?? msg.innings ?? 1)
          : (match?.currentInnings ?? 1);

        return {
          balls,
          lastSeq,
          pendingCommentary,
          currentInnings: activeInnings,
          scoreboard: computeScoreboard(balls, activeInnings),
        };
      });
      return;
    }

    if (msg.type === 'commentary') {
      const { ballSeq, text } = msg;
      if (typeof ballSeq !== 'number' || typeof text !== 'string') return;
      set((state) => {
        const idx = state.balls.findIndex((b) => b.seq === ballSeq);
        if (idx === -1) {
          return {
            pendingCommentary: setBoundedPending(state.pendingCommentary, ballSeq, text),
          };
        }
        const updatedBalls = [...state.balls];
        updatedBalls[idx] = { ...updatedBalls[idx], commentary: text };
        return { balls: updatedBalls };
      });
      return;
    }

    if (msg.type === 'chat') {
      if (!msg.id) return;
      set((state) => {
        if (state.chatMessages.some((c) => c.id === msg.id)) {
          return state;
        }
        return {
          chatMessages: [...state.chatMessages, msg].slice(-100),
        };
      });
    }
  },

  resetForTest() {
    set({
      matches: [],
      selectedMatchId: null,
      currentInnings: 1,
      balls: [],
      lastSeq: 0,
      scoreboard: null,
      chatMessages: [],
      pendingCommentary: {},
      submittedPredictions: {},
      leaderboard: [],
      leaderboardLoading: false,
      leaderboardError: '',
      wsStatus: 'disconnected',
      loading: false,
      error: '',
    });
  },
}));
