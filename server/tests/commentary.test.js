import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { prisma } from '../src/lib/prisma.js';
import { createSimulatorManager } from '../src/services/simulatorService.js';
import { createWsHub } from '../src/ws/wsServer.js';
import { createCommentaryService } from '../src/services/commentaryService.js';

const MATCH_A = 'test-match-m6a-a';
const MATCH_B = 'test-match-m6a-b';

async function cleanup() {
  await prisma.ball.deleteMany({ where: { matchId: { in: [MATCH_A, MATCH_B] } } });
  await prisma.match.deleteMany({ where: { id: { in: [MATCH_A, MATCH_B] } } });
}

beforeEach(async () => {
  await cleanup();
  await prisma.match.createMany({
    data: [
      { id: MATCH_A, title: 'M6A Match A', teamA: 'IND', teamB: 'AUS', status: 'LIVE', currentInnings: 1 },
      { id: MATCH_B, title: 'M6A Match B', teamA: 'ENG', teamB: 'NZ', status: 'LIVE', currentInnings: 1 },
    ],
  });
});

after(async () => {
  await cleanup();
  await prisma.$disconnect();
});

test('Commentary is generated asynchronously for a persisted ball and broadcast to subscribed match only', async () => {
  const server = http.createServer();
  const wsHub = createWsHub({ server, prisma });
  const commentaryService = createCommentaryService({
    prisma,
    apiKey: 'fake-key',
    fetchFn: async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Kohli drives cleanly through covers for four!' }] } }],
      }),
    }),
    onCommentary: (matchId, payload) => wsHub.broadcastCommentary(matchId, payload),
  });

  const sim = createSimulatorManager({
    prisma,
    onBall: (matchId, ball) => {
      wsHub.broadcastBall(matchId, ball);
      commentaryService.enqueueCommentary(matchId, ball);
    },
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    const connectWs = (matchId) => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${matchId}&since=0`);
      const msgs = [];
      ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
      ws.on('open', () => resolve({ ws, msgs }));
      ws.on('error', reject);
    });

    const clientA = await connectWs(MATCH_A);
    const clientB = await connectWs(MATCH_B);
    await new Promise((r) => setTimeout(r, 150));

    const ball = await sim.generateAndPersistNextBall(MATCH_A, {
      batterRuns: 4, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    });

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for commentary')), 3000);
      const check = setInterval(() => {
        if (clientA.msgs.length >= 2) {
          clearInterval(check);
          clearTimeout(timeout);
          resolve();
        }
      }, 20);
    });

    assert.equal(clientA.msgs.length, 2);
    assert.equal(clientA.msgs[0].type, 'ball');
    assert.equal(clientA.msgs[0].seq, ball.seq);
    assert.equal(clientA.msgs[1].type, 'commentary');
    assert.equal(clientA.msgs[1].ballSeq, ball.seq);
    assert.equal(clientA.msgs[1].text, 'Kohli drives cleanly through covers for four!');

    assert.equal(clientB.msgs.length, 0);

    const updatedBall = await prisma.ball.findFirst({ where: { matchId: MATCH_A, seq: ball.seq } });
    assert.equal(updatedBall.commentary, 'Kohli drives cleanly through covers for four!');

    clientA.ws.close();
    clientB.ws.close();
  } finally {
    sim.stopAll();
    wsHub.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Ball delivery is not delayed by slow Gemini and Gemini failure/timeout does not affect live scoring', async () => {
  const commentaryService = createCommentaryService({
    prisma,
    apiKey: 'fake-key',
    timeoutMs: 30,
    fetchFn: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    }),
  });

  const sim = createSimulatorManager({
    prisma,
    onBall: (matchId, ball) => {
      commentaryService.enqueueCommentary(matchId, ball);
    },
  });

  const start = Date.now();
  const ball = await sim.generateAndPersistNextBall(MATCH_A, {
    batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });
  const elapsed = Date.now() - start;

  assert.equal(ball.seq, 1);
  assert.ok(elapsed < 2000, `Ball persistence took ${elapsed}ms`);

  await new Promise((r) => setTimeout(r, 80));
  const stored = await prisma.ball.findFirst({ where: { matchId: MATCH_A, seq: 1 } });
  assert.equal(stored.commentary, null);
});

test('Duplicate events do not generate duplicate commentary', async () => {
  let geminiCalls = 0;
  const commentaryService = createCommentaryService({
    prisma,
    apiKey: 'fake-key',
    fetchFn: async () => {
      geminiCalls += 1;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Single taken.' }] } }],
        }),
      };
    },
  });

  const ball = {
    matchId: MATCH_A,
    seq: 99,
    innings: 1,
    over: 1,
    ball: 1,
    batsman: 'V. Kohli',
    bowler: 'M. Starc',
    batterRuns: 1,
    extras: 0,
    extraType: 'NONE',
    totalRuns: 1,
    isWicket: false,
    wicketType: null,
    isLegal: true,
  };

  await Promise.all([
    commentaryService.enqueueCommentary(MATCH_A, ball),
    commentaryService.enqueueCommentary(MATCH_A, ball),
  ]);

  assert.equal(geminiCalls, 1);
});

test('Zero-row DB update does not broadcast commentary', async () => {
  let broadcastCalled = false;
  const mockPrisma = {
    ball: {
      updateMany: async () => ({ count: 0 }),
    },
  };
  const commentaryService = createCommentaryService({
    prisma: mockPrisma,
    apiKey: 'fake-key',
    fetchFn: async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Clean single to mid-on.' }] } }],
      }),
    }),
    onCommentary: () => {
      broadcastCalled = true;
    },
  });

  const result = await commentaryService.enqueueCommentary(MATCH_A, {
    matchId: MATCH_A,
    seq: 101,
    innings: 1,
    over: 1,
    ball: 1,
    batsman: 'V. Kohli',
    bowler: 'M. Starc',
    batterRuns: 1,
    extras: 0,
    extraType: 'NONE',
    totalRuns: 1,
    isWicket: false,
    wicketType: null,
    isLegal: true,
  });

  assert.equal(result, null);
  assert.equal(broadcastCalled, false);
});

test('Strict AI output validation rejects >25 words, multiple sentences, multiline, empty, and malformed responses', async () => {
  const invalidOutputs = [
    '',
    '   ',
    'Line one.\nLine two.',
    'First sentence. Second sentence.',
    Array.from({ length: 26 }, (_, i) => `word${i}`).join(' ') + '.',
  ];

  for (let i = 0; i < invalidOutputs.length; i += 1) {
    let broadcastCalled = false;
    const commentaryService = createCommentaryService({
      prisma,
      apiKey: 'fake-key',
      fetchFn: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: invalidOutputs[i] }] } }],
        }),
      }),
      onCommentary: () => {
        broadcastCalled = true;
      },
    });

    const result = await commentaryService.enqueueCommentary(MATCH_A, {
      matchId: MATCH_A,
      seq: 200 + i,
      innings: 1,
      over: 1,
      ball: 1,
      batsman: 'V. Kohli',
      bowler: 'M. Starc',
      batterRuns: 1,
      extras: 0,
      extraType: 'NONE',
      totalRuns: 1,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    });

    assert.equal(result, null, `Expected invalid output #${i} to be rejected`);
    assert.equal(broadcastCalled, false);
  }
});

test('Commentary with player initials is accepted while multiple sentences are rejected', async () => {
  const validCases = [
    { batsman: 'V. Kohli', bowler: 'M. Starc', text: 'V. Kohli drives M. Starc cleanly for four!' },
    { batsman: 'R. Sharma', bowler: 'A. Zampa', text: 'R. Sharma sweeps A. Zampa for a single.' },
  ];

  for (let i = 0; i < validCases.length; i += 1) {
    const { batsman, bowler, text } = validCases[i];
    const validService = createCommentaryService({
      prisma: { ball: { updateMany: async () => ({ count: 1 }) } },
      apiKey: 'fake-key',
      fetchFn: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text }] } }],
        }),
      }),
    });

    const result = await validService.enqueueCommentary(MATCH_A, {
      matchId: MATCH_A, seq: 300 + i, innings: 1, over: 1, ball: i + 1,
      batsman, bowler, batterRuns: 4, extras: 0,
      extraType: 'NONE', totalRuns: 4, isWicket: false, wicketType: null, isLegal: true,
    });
    assert.equal(result, text);
  }

  const invalidCases = [
    'V. Kohli hits four. M. Starc looks frustrated.',
    'Four runs. A brilliant shot!',
    'Excellent delivery! Another wicket!',
    'Grade A. Brilliant shot!',
  ];

  for (let i = 0; i < invalidCases.length; i += 1) {
    const multiService = createCommentaryService({
      prisma: { ball: { updateMany: async () => ({ count: 1 }) } },
      apiKey: 'fake-key',
      fetchFn: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: invalidCases[i] }] } }],
        }),
      }),
    });

    const result = await multiService.enqueueCommentary(MATCH_A, {
      matchId: MATCH_A, seq: 320 + i, innings: 1, over: 1, ball: i + 1,
      batsman: 'V. Kohli', bowler: 'M. Starc', batterRuns: 4, extras: 0,
      extraType: 'NONE', totalRuns: 4, isWicket: false, wicketType: null, isLegal: true,
    });
    assert.equal(result, null, `Expected multiple sentences to be rejected: ${invalidCases[i]}`);
  }
});

test('Malformed Gemini response structures return null and do not broadcast', async () => {
  const malformedPayloads = [
    {},
    { candidates: [{}] },
    { candidates: [{ content: {} }] },
    { candidates: [{ content: { parts: [{}] } }] },
    { candidates: [{ content: { parts: [{ text: 123 }] } }] },
  ];

  for (let i = 0; i < malformedPayloads.length; i += 1) {
    let broadcastCalled = false;
    const service = createCommentaryService({
      prisma,
      apiKey: 'fake-key',
      fetchFn: async () => ({
        ok: true,
        json: async () => malformedPayloads[i],
      }),
      onCommentary: () => {
        broadcastCalled = true;
      },
    });

    const result = await service.enqueueCommentary(MATCH_A, {
      matchId: MATCH_A, seq: 400 + i, innings: 1, over: 1, ball: 1,
      batsman: 'V. Kohli', bowler: 'M. Starc', batterRuns: 1, extras: 0,
      extraType: 'NONE', totalRuns: 1, isWicket: false, wicketType: null, isLegal: true,
    });

    assert.equal(result, null, `Expected malformed payload #${i} to return null`);
    assert.equal(broadcastCalled, false);
  }
});
