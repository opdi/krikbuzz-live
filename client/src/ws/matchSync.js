const DEFAULT_WS_BASE = import.meta.env?.VITE_WS_BASE_URL || 'ws://localhost:4000';

/**
 * Pure, testable synchronization controller for REST history + WebSocket live stream.
 * Guarantees:
 * - Single active WebSocket per controller (no duplicate connections).
 * - Exponential backoff on disconnect or constructor failure, always using latest `lastSeq`.
 * - Match-switch and unmount safety via monotonic `generation` token.
 */
export function createMatchSyncController({
  store,
  api,
  wsBase = DEFAULT_WS_BASE,
  createWebSocket = (url) => new WebSocket(url),
  baseDelayMs = 1000,
  maxDelayMs = 15000,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  let generation = 0;
  let activeSocket = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let disposed = false;

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function closeActiveSocket() {
    clearReconnectTimer();
    if (activeSocket) {
      const sock = activeSocket;
      activeSocket = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      if (sock.readyState === 0 || sock.readyState === 1) {
        sock.close();
      }
    }
  }

  function scheduleReconnect(matchId, gen) {
    if (disposed || gen !== generation) return;
    if (reconnectTimer !== null) return;

    const delay = Math.min(maxDelayMs, baseDelayMs * (2 ** reconnectAttempt));
    reconnectAttempt += 1;
    reconnectTimer = setTimeoutFn(() => {
      reconnectTimer = null;
      connectSocket(matchId, gen);
    }, delay);
  }

  function connectSocket(matchId, gen) {
    if (disposed || gen !== generation) return;
    if (activeSocket) return; // Prevent duplicate simultaneous sockets

    const since = store.getState().lastSeq;
    const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;

    let ws;
    try {
      ws = createWebSocket(url);
    } catch {
      store.getState().setWsStatus('error');
      scheduleReconnect(matchId, gen);
      return;
    }

    activeSocket = ws;
    store.getState().setWsStatus('connecting');

    ws.onopen = () => {
      if (disposed || gen !== generation || activeSocket !== ws) {
        ws.close();
        return;
      }
      reconnectAttempt = 0;
      store.getState().setWsStatus('connected');
    };

    ws.onmessage = (event) => {
      if (disposed || gen !== generation || activeSocket !== ws) return;
      try {
        const msg = JSON.parse(event.data);
        store.getState().applyWsEvent(matchId, msg);
      } catch {
        // Ignore malformed non-JSON frames
      }
    };

    ws.onerror = () => {
      if (disposed || gen !== generation || activeSocket !== ws) return;
      store.getState().setWsStatus('error');
    };

    ws.onclose = () => {
      if (activeSocket === ws) {
        activeSocket = null;
      }
      if (disposed || gen !== generation) return;
      store.getState().setWsStatus('disconnected');
      scheduleReconnect(matchId, gen);
    };
  }

  async function syncMatch(matchId) {
    if (disposed || !matchId) return;

    generation += 1;
    const gen = generation;
    reconnectAttempt = 0;
    closeActiveSocket();

    store.getState().setLoading(true);
    store.getState().setError('');

    try {
      const data = await api.getBalls(matchId, 0);
      if (disposed || gen !== generation) return;

      store.getState().setInitialBalls(matchId, data?.balls ?? []);
      store.getState().setLoading(false);
      connectSocket(matchId, gen);
    } catch (err) {
      if (disposed || gen !== generation) return;
      store.getState().setLoading(false);
      store.getState().setError(err?.message || 'Failed to load match history');
    }
  }

  async function initialize() {
    if (disposed) return;
    const gen = ++generation;
    store.getState().setLoading(true);
    store.getState().setError('');

    try {
      const data = await api.getMatches();
      if (disposed || gen !== generation) return;

      const matches = data?.matches ?? [];
      store.getState().setMatches(matches);

      const selectedId = store.getState().selectedMatchId;
      if (selectedId) {
        await syncMatch(selectedId);
      } else {
        store.getState().setLoading(false);
      }
    } catch (err) {
      if (disposed || gen !== generation) return;
      store.getState().setLoading(false);
      store.getState().setError(err?.message || 'Failed to load matches');
    }
  }

  async function switchMatch(matchId) {
    if (disposed || !matchId) return;
    store.getState().selectMatch(matchId);
    await syncMatch(matchId);
  }

  function dispose() {
    disposed = true;
    generation += 1;
    closeActiveSocket();
  }

  return {
    initialize,
    switchMatch,
    dispose,
    getActiveSocketCount: () => (activeSocket ? 1 : 0),
  };
}
