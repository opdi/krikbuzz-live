import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { useMatchStore, computeScoreboard } from '../src/store/useMatchStore.js';
import { createMatchSyncController } from '../src/ws/matchSync.js';

function createMockSocketFactory() {
  const sockets = [];
  function createWebSocket(url) {
    const sock = {
      url,
      readyState: 1,
      closed: false,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      close() {
        this.closed = true;
        this.readyState = 3;
      },
      emitOpen() {
        this.readyState = 1;
        this.onopen?.();
      },
      emitMessage(payload) {
        this.onmessage?.({ data: JSON.stringify(payload) });
      },
      emitClose() {
        this.readyState = 3;
        this.onclose?.();
      },
    };
    sockets.push(sock);
    return sock;
  }
  return { createWebSocket, sockets };
}

beforeEach(() => {
  useMatchStore.getState().resetForTest();
});

test('Initial history loading selects demo, sorts/deduplicates balls, sets lastSeq, and computes scoreboard', async () => {
  const { createWebSocket, sockets } = createMockSocketFactory();
  const api = {
    getMatches: async () => ({
      matches: [
        { id: 'other', title: 'Other', currentInnings: 1, scoreboard: { runs: 0, wickets: 0, overs: '0.0', runRate: 0 } },
        { id: 'demo', title: 'Demo', currentInnings: 1, scoreboard: { runs: 0, wickets: 0, overs: '0.0', runRate: 0 } },
      ],
    }),
    getBalls: async (matchId, since) => {
      assert.equal(matchId, 'demo');
      assert.equal(since, 0);
      return {
        balls: [
          { seq: 2, innings: 1, over: 1, ball: 1, batterRuns: 0, extras: 1, extraType: 'WIDE', totalRuns: 1, isLegal: false, isWicket: false },
          { seq: 1, innings: 1, over: 1, ball: 1, batterRuns: 4, extras: 0, extraType: 'NONE', totalRuns: 4, isLegal: true, isWicket: false },
          { seq: 2, innings: 1, over: 1, ball: 1, batterRuns: 0, extras: 1, extraType: 'WIDE', totalRuns: 1, isLegal: false, isWicket: false },
        ],
      };
    },
  };

  const controller = createMatchSyncController({
    store: useMatchStore,
    api,
    wsBase: 'ws://localhost:4000',
    createWebSocket,
  });

  await controller.initialize();
  const state = useMatchStore.getState();

  assert.equal(state.selectedMatchId, 'demo');
  assert.deepEqual(state.balls.map((b) => b.seq), [1, 2]);
  assert.equal(state.lastSeq, 2);
  // 1 legal ball, 1 wide -> 5 runs, 0.1 overs, RR 30
  assert.equal(state.scoreboard.runs, 5);
  assert.equal(state.scoreboard.legalBalls, 1);
  assert.equal(state.scoreboard.overs, '0.1');
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].url, 'ws://localhost:4000/ws?matchId=demo&since=2');

  controller.dispose();
});

test('Duplicate and out-of-order ball events are deduplicated and sorted, without advancing lastSeq past a gap', () => {
  const store = useMatchStore;
  store.getState().setMatches([{ id: 'demo', title: 'Demo', currentInnings: 1 }]);
  store.getState().setInitialBalls('demo', [
    { seq: 1, innings: 1, batterRuns: 1, extras: 0, totalRuns: 1, isLegal: true, isWicket: false },
  ]);

  // seq 3 arrives before seq 2 -> lastSeq must remain 1
  store.getState().applyWsEvent('demo', {
    type: 'ball', seq: 3, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false,
  });
  assert.equal(store.getState().lastSeq, 1);

  // seq 2 arrives -> cursor advances through 2 and 3 to 3
  store.getState().applyWsEvent('demo', {
    type: 'ball', seq: 2, innings: 1, batterRuns: 2, extras: 0, totalRuns: 2, isLegal: true, isWicket: false,
  });
  // Duplicate seq 2
  store.getState().applyWsEvent('demo', {
    type: 'ball', seq: 2, innings: 1, batterRuns: 6, extras: 0, totalRuns: 6, isLegal: true, isWicket: false,
  });

  const state = store.getState();
  assert.deepEqual(state.balls.map((b) => b.seq), [1, 2, 3]);
  assert.equal(state.lastSeq, 3);
  assert.equal(state.scoreboard.runs, 7);
});

test('Commentary attaches to matching ball whether arriving before or after ball, without advancing lastSeq', () => {
  const store = useMatchStore;
  store.getState().setMatches([{ id: 'demo', title: 'Demo', currentInnings: 1 }]);

  // Commentary arrives BEFORE ball #1
  store.getState().applyWsEvent('demo', { type: 'commentary', ballSeq: 1, text: 'Early commentary!' });
  assert.equal(store.getState().lastSeq, 0);

  store.getState().applyWsEvent('demo', {
    type: 'ball', seq: 1, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false,
  });
  assert.equal(store.getState().balls[0].commentary, 'Early commentary!');

  // Ball #2 arrives, then commentary arrives AFTER
  store.getState().applyWsEvent('demo', {
    type: 'ball', seq: 2, innings: 1, batterRuns: 1, extras: 0, totalRuns: 1, isLegal: true, isWicket: false,
  });
  store.getState().applyWsEvent('demo', { type: 'commentary', ballSeq: 2, text: 'Late commentary!' });
  assert.equal(store.getState().balls[1].commentary, 'Late commentary!');

  // Chat event does not affect lastSeq
  store.getState().applyWsEvent('demo', { type: 'chat', id: 'c1', text: 'Go India!', senderName: 'Fan' });
  assert.equal(store.getState().lastSeq, 2);
  assert.equal(store.getState().chatMessages.length, 1);
});

test('Reconnection uses exponential backoff, sends latest lastSeq, and replays missed balls', async () => {
  const { createWebSocket, sockets } = createMockSocketFactory();
  const scheduled = [];
  const api = {
    getMatches: async () => ({ matches: [{ id: 'demo', title: 'Demo', currentInnings: 1 }] }),
    getBalls: async () => ({
      balls: [{ seq: 1, innings: 1, batterRuns: 1, extras: 0, totalRuns: 1, isLegal: true, isWicket: false }],
    }),
  };

  const controller = createMatchSyncController({
    store: useMatchStore,
    api,
    wsBase: 'ws://localhost:4000',
    createWebSocket,
    baseDelayMs: 500,
    maxDelayMs: 2000,
    setTimeoutFn: (fn, delay) => {
      scheduled.push({ fn, delay });
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });

  await controller.initialize();
  sockets[0].emitOpen();
  sockets[0].emitMessage({
    type: 'ball', seq: 2, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false,
  });
  assert.equal(useMatchStore.getState().lastSeq, 2);

  // Disconnect #1 -> backoff 500ms, reconnects with since=2
  sockets[0].emitClose();
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 500);
  scheduled[0].fn();

  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].url, 'ws://localhost:4000/ws?matchId=demo&since=2');

  // Missed ball #3 replayed on reconnect
  sockets[1].emitOpen();
  sockets[1].emitMessage({
    type: 'ball', seq: 3, innings: 1, batterRuns: 6, extras: 0, totalRuns: 6, isLegal: true, isWicket: false,
  });
  assert.equal(useMatchStore.getState().lastSeq, 3);
  assert.equal(useMatchStore.getState().scoreboard.runs, 11);

  // Disconnect #2 (500ms), then #3 without open (1000ms)
  sockets[1].emitClose();
  assert.equal(scheduled[1].delay, 500);
  scheduled[1].fn();
  sockets[2].emitClose();
  assert.equal(scheduled[2].delay, 1000);

  controller.dispose();
});

test('Match switching closes old socket, resets state, prevents contamination, and avoids duplicate sockets', async () => {
  const { createWebSocket, sockets } = createMockSocketFactory();
  const api = {
    getMatches: async () => ({
      matches: [
        { id: 'demo', title: 'Demo', currentInnings: 1 },
        { id: 'm2', title: 'Match 2', currentInnings: 1 },
      ],
    }),
    getBalls: async (matchId) => ({
      balls: matchId === 'demo'
        ? [{ seq: 1, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false }]
        : [{ seq: 1, innings: 1, batterRuns: 2, extras: 0, totalRuns: 2, isLegal: true, isWicket: false }],
    }),
  };

  const controller = createMatchSyncController({
    store: useMatchStore,
    api,
    wsBase: 'ws://localhost:4000',
    createWebSocket,
  });

  await controller.initialize();
  assert.equal(controller.getActiveSocketCount(), 1);
  const oldSocket = sockets[0];

  await controller.switchMatch('m2');
  assert.equal(oldSocket.closed, true);
  assert.equal(controller.getActiveSocketCount(), 1);
  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].url, 'ws://localhost:4000/ws?matchId=m2&since=1');

  // Late event from old match must not contaminate m2
  oldSocket.emitMessage({
    type: 'ball', matchId: 'demo', seq: 99, innings: 1, batterRuns: 6, extras: 0, totalRuns: 6, isLegal: true, isWicket: false,
  });
  useMatchStore.getState().applyWsEvent('demo', {
    type: 'ball', matchId: 'demo', seq: 100, innings: 1, batterRuns: 6, extras: 0, totalRuns: 6, isLegal: true, isWicket: false,
  });

  const state = useMatchStore.getState();
  assert.equal(state.selectedMatchId, 'm2');
  assert.deepEqual(state.balls.map((b) => b.seq), [1]);
  assert.equal(state.scoreboard.runs, 2);

  controller.dispose();
  assert.equal(controller.getActiveSocketCount(), 0);
});

test('computeScoreboard counts only legal deliveries for overs and runRate', () => {
  const sb = computeScoreboard([
    { innings: 1, batterRuns: 0, extras: 1, totalRuns: 1, isLegal: false, isWicket: false },
    { innings: 1, batterRuns: 1, extras: 1, totalRuns: 2, isLegal: false, isWicket: false },
    { innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false },
  ], 1);
  assert.equal(sb.runs, 7);
  assert.equal(sb.legalBalls, 1);
  assert.equal(sb.overs, '0.1');
  assert.equal(sb.runRate, 42);
});

test('Sequence gap on disconnect uses since=1 and filling gap advances lastSeq to 3', async () => {
  const { createWebSocket, sockets } = createMockSocketFactory();
  const scheduled = [];
  const api = {
    getMatches: async () => ({ matches: [{ id: 'demo', title: 'Demo', currentInnings: 1 }] }),
    getBalls: async () => ({
      balls: [{ seq: 1, innings: 1, batterRuns: 1, extras: 0, totalRuns: 1, isLegal: true, isWicket: false }],
    }),
  };

  const controller = createMatchSyncController({
    store: useMatchStore,
    api,
    wsBase: 'ws://localhost:4000',
    createWebSocket,
    baseDelayMs: 500,
    setTimeoutFn: (fn, delay) => {
      scheduled.push({ fn, delay });
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });

  await controller.initialize();
  sockets[0].emitOpen();
  // Receive seq 3 while seq 2 is missing -> lastSeq stays 1
  sockets[0].emitMessage({
    type: 'ball', seq: 3, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false,
  });
  assert.equal(useMatchStore.getState().lastSeq, 1);

  sockets[0].emitClose();
  scheduled[0].fn();
  assert.equal(sockets[1].url, 'ws://localhost:4000/ws?matchId=demo&since=1');

  // Replayed seq 2 and duplicate seq 3 arrive -> lastSeq advances to 3 without duplicates
  sockets[1].emitOpen();
  sockets[1].emitMessage({
    type: 'ball', seq: 2, innings: 1, batterRuns: 2, extras: 0, totalRuns: 2, isLegal: true, isWicket: false,
  });
  sockets[1].emitMessage({
    type: 'ball', seq: 3, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: false,
  });

  const state = useMatchStore.getState();
  assert.equal(state.lastSeq, 3);
  assert.deepEqual(state.balls.map((b) => b.seq), [1, 2, 3]);
  assert.equal(state.scoreboard.runs, 7);

  controller.dispose();
});

test('Innings transition updates currentInnings and computes scoreboard for active innings only while preserving feed', () => {
  const store = useMatchStore;
  store.getState().setMatches([{ id: 'demo', title: 'Demo', currentInnings: 1 }]);
  store.getState().setInitialBalls('demo', [
    { seq: 1, innings: 1, batterRuns: 6, extras: 0, totalRuns: 6, isLegal: true, isWicket: false },
    { seq: 2, innings: 1, batterRuns: 4, extras: 0, totalRuns: 4, isLegal: true, isWicket: true },
  ]);
  assert.equal(store.getState().currentInnings, 1);
  assert.equal(store.getState().scoreboard.runs, 10);

  // Innings 2 delivery arrives even though match metadata still says currentInnings: 1
  store.getState().applyWsEvent('demo', {
    type: 'ball', seq: 3, innings: 2, batterRuns: 2, extras: 0, totalRuns: 2, isLegal: true, isWicket: false,
  });

  const state = store.getState();
  assert.equal(state.currentInnings, 2);
  assert.equal(state.balls.length, 3);
  assert.equal(state.scoreboard.innings, 2);
  assert.equal(state.scoreboard.runs, 2);
  assert.equal(state.scoreboard.wickets, 0);
  assert.equal(state.scoreboard.overs, '0.1');
});

test('Late REST history response arriving after match switch is ignored', async () => {
  const { createWebSocket, sockets } = createMockSocketFactory();
  let resolveDemoBalls;
  const demoBallsPromise = new Promise((r) => { resolveDemoBalls = r; });

  const api = {
    getMatches: async () => ({
      matches: [
        { id: 'demo', title: 'Demo', currentInnings: 1 },
        { id: 'm2', title: 'Match 2', currentInnings: 1 },
      ],
    }),
    getBalls: (matchId) => {
      if (matchId === 'demo') return demoBallsPromise;
      return Promise.resolve({
        balls: [{ seq: 1, innings: 1, batterRuns: 1, extras: 0, totalRuns: 1, isLegal: true, isWicket: false }],
      });
    },
  };

  const controller = createMatchSyncController({
    store: useMatchStore,
    api,
    wsBase: 'ws://localhost:4000',
    createWebSocket,
  });

  const initPromise = controller.initialize();
  await new Promise((r) => setTimeout(r, 10));
  await controller.switchMatch('m2');

  // Now resolve the stale demo REST response
  resolveDemoBalls({
    balls: [{ seq: 1, innings: 1, batterRuns: 6, extras: 0, totalRuns: 6, isLegal: true, isWicket: false }],
  });
  await initPromise;

  const state = useMatchStore.getState();
  assert.equal(state.selectedMatchId, 'm2');
  assert.equal(state.scoreboard.runs, 1);
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].url, 'ws://localhost:4000/ws?matchId=m2&since=1');

  controller.dispose();
});

test('WebSocket construction failure schedules exponential backoff and recovers on next attempt', async () => {
  const { createWebSocket, sockets } = createMockSocketFactory();
  const scheduled = [];
  let attempt = 0;

  const api = {
    getMatches: async () => ({ matches: [{ id: 'demo', title: 'Demo', currentInnings: 1 }] }),
    getBalls: async () => ({
      balls: [{ seq: 1, innings: 1, batterRuns: 1, extras: 0, totalRuns: 1, isLegal: true, isWicket: false }],
    }),
  };

  const controller = createMatchSyncController({
    store: useMatchStore,
    api,
    wsBase: 'ws://localhost:4000',
    createWebSocket: (url) => {
      attempt += 1;
      if (attempt === 1) throw new Error('Sync WS failure');
      return createWebSocket(url);
    },
    baseDelayMs: 500,
    setTimeoutFn: (fn, delay) => {
      scheduled.push({ fn, delay });
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });

  await controller.initialize();
  assert.equal(useMatchStore.getState().wsStatus, 'error');
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 500);

  // Trigger recovery attempt
  scheduled[0].fn();
  assert.equal(sockets.length, 1);
  sockets[0].emitOpen();
  assert.equal(useMatchStore.getState().wsStatus, 'connected');

  controller.dispose();
});
