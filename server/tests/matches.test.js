import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import WebSocket from 'ws';
import { prisma } from '../src/lib/prisma.js';
import { createApp } from '../src/app.js';
import { ensureDemoMatch, recordBall, computeScoreboard } from '../src/services/matchService.js';
import { createSimulatorManager } from '../src/services/simulatorService.js';
import { createWsHub } from '../src/ws/wsServer.js';

const TEST_MATCH_ID = 'test-match-m3';

async function cleanupTestMatch() {
  await prisma.ball.deleteMany({ where: { matchId: TEST_MATCH_ID } });
  await prisma.match.deleteMany({ where: { id: TEST_MATCH_ID } });
}

beforeEach(async () => {
  await cleanupTestMatch();
  await prisma.match.create({
    data: {
      id: TEST_MATCH_ID,
      title: 'Test Match M3',
      teamA: 'IND',
      teamB: 'AUS',
      status: 'LIVE',
      currentInnings: 1,
    },
  });
});

after(async () => {
  await cleanupTestMatch();
  await prisma.$disconnect();
});

test('GET /api/matches returns available matches including demo', async () => {
  await ensureDemoMatch(prisma);
  const app = createApp({ prismaClient: prisma });
  const res = await request(app).get('/api/matches');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.matches));
  assert.ok(res.body.matches.some((m) => m.id === 'demo'));
  assert.ok(res.body.matches.some((m) => m.id === TEST_MATCH_ID));
});

test('GET /api/matches/:id/balls returns 404 for unknown match and 400 for invalid since', async () => {
  const app = createApp({ prismaClient: prisma });

  const notFound = await request(app).get('/api/matches/does-not-exist/balls?since=0');
  assert.equal(notFound.status, 404);

  const badSince = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=abc`);
  assert.equal(badSince.status, 400);
});

test('GET /api/matches/:id/balls?since=<seq> returns balls after since in ascending seq order', async () => {
  const sim = createSimulatorManager({ prisma });
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 4, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 6, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });

  const app = createApp({ prismaClient: prisma, simulator: sim });
  const allRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=0`);
  assert.equal(allRes.status, 200);
  assert.equal(allRes.body.balls.length, 3);
  assert.deepEqual(allRes.body.balls.map((b) => b.seq), [1, 2, 3]);

  const sinceRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=1`);
  assert.equal(sinceRes.status, 200);
  assert.deepEqual(sinceRes.body.balls.map((b) => b.seq), [2, 3]);
});

test('Simulator handles legal-ball progression, wides, no-balls, and duplicate prevention', async () => {
  const sim = createSimulatorManager({ prisma });

  // 1. Wide does not increment legal balls
  const wide = await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 0, extras: 1, extraType: 'WIDE', isLegal: false, isWicket: false,
  });
  assert.equal(wide.isLegal, false);
  assert.equal(wide.over, 1);
  assert.equal(wide.ball, 1);

  // 2. No-ball does not increment legal balls
  const noBall = await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 1, extras: 1, extraType: 'NO_BALL', isLegal: false, isWicket: false,
  });
  assert.equal(noBall.isLegal, false);
  assert.equal(noBall.totalRuns, 2);

  // 3. Six legal balls complete over 1; 7th legal ball starts over 2
  for (let i = 0; i < 6; i += 1) {
    const b = await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    });
    assert.equal(b.over, 1);
    assert.equal(b.ball, i + 1);
  }
  const over2Ball1 = await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 0, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });
  assert.equal(over2Ball1.over, 2);
  assert.equal(over2Ball1.ball, 1);

  const balls = await prisma.ball.findMany({ where: { matchId: TEST_MATCH_ID }, orderBy: { seq: 'asc' } });
  const sb = computeScoreboard(balls, 1);
  assert.equal(sb.legalBalls, 7);
  assert.equal(sb.overs, '1.1');
  assert.equal(sb.runs, 9);

  // 4. Duplicate simulator prevention
  const first = sim.startSimulator(TEST_MATCH_ID, { intervalMs: 5000 });
  const second = sim.startSimulator(TEST_MATCH_ID, { intervalMs: 5000 });
  assert.equal(first.started, true);
  assert.equal(second.started, false);
  assert.equal(second.alreadyRunning, true);
  sim.stopAll();
});

test('Concurrent recordBall calls allocate strictly increasing unique seq numbers', async () => {
  const promises = Array.from({ length: 6 }, (_, idx) =>
    recordBall(prisma, TEST_MATCH_ID, {
      innings: 1,
      over: 1,
      ballInOver: idx + 1,
      batterRuns: 1,
      extras: 0,
      extraType: 'NONE',
      totalRuns: 1,
      isWicket: false,
      isLegal: true,
      batsman: 'V. Kohli',
      bowler: 'M. Starc',
    })
  );

  const results = await Promise.all(promises);
  const seqs = results.map((r) => r.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6]);
});

test('WebSocket delivers live balls to multiple clients and replays missed balls in order without duplicates', async () => {
  const server = http.createServer();
  const wsHub = createWsHub({ server, prisma });
  const sim = createSimulatorManager({
    prisma,
    onBall: (matchId, ball) => wsHub.broadcastBall(matchId, ball),
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    // Persist 2 initial balls before any client connects
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    });
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 2, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    });

    const connectWs = (since) => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${TEST_MATCH_ID}&since=${since}`);
      const received = [];
      ws.on('message', (data) => received.push(JSON.parse(data.toString())));
      ws.on('open', () => resolve({ ws, received }));
      ws.on('error', reject);
    });

    // Client A connects with since=0 (receives replay 1, 2)
    // Client B connects with since=1 (receives replay 2)
    const clientA = await connectWs(0);
    const clientB = await connectWs(1);

    await new Promise((r) => setTimeout(r, 250));

    // Broadcast live ball #3
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 4, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    });

    await new Promise((r) => setTimeout(r, 250));

    assert.deepEqual(clientA.received.map((m) => m.seq), [1, 2, 3]);
    assert.deepEqual(clientB.received.map((m) => m.seq), [2, 3]);
    assert.equal(clientA.received[0].type, 'ball');

    // Reconnect Client C with since=1 to verify ordered replay + no duplicates
    const clientC = await connectWs(1);
    await new Promise((r) => setTimeout(r, 250));
    assert.deepEqual(clientC.received.map((m) => m.seq), [2, 3]);

    clientA.ws.close();
    clientB.ws.close();
    clientC.ws.close();
  } finally {
    sim.stopAll();
    wsHub.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
