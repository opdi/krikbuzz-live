import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import WebSocket from 'ws';
import { prisma } from '../src/lib/prisma.js';
import { createApp } from '../src/app.js';
import { createWsHub } from '../src/ws/wsServer.js';
import { createSlidingWindowLimiter } from '../src/services/rateLimitService.js';
import { createGeminiModerator } from '../src/services/moderationService.js';

const MATCH_A = 'test-match-m5-a';
const MATCH_B = 'test-match-m5-b';

async function cleanup() {
  await prisma.chatMessage.deleteMany({ where: { matchId: { in: [MATCH_A, MATCH_B] } } });
  await prisma.match.deleteMany({ where: { id: { in: [MATCH_A, MATCH_B] } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: 'm5-' } } });
}

async function signupFan(app, suffix) {
  const res = await request(app)
    .post('/api/auth/signup')
    .send({
      email: `m5-fan-${suffix}@example.com`,
      password: 'Password123!',
      name: `Fan ${suffix}`,
    });
  assert.equal(res.status, 201);
  return res.body;
}

beforeEach(async () => {
  await cleanup();
  await prisma.match.createMany({
    data: [
      { id: MATCH_A, title: 'M5 Match A', teamA: 'IND', teamB: 'AUS', status: 'LIVE', currentInnings: 1 },
      { id: MATCH_B, title: 'M5 Match B', teamA: 'ENG', teamB: 'NZ', status: 'LIVE', currentInnings: 1 },
    ],
  });
});

after(async () => {
  await cleanup();
  await prisma.$disconnect();
});

test('POST /api/matches/:id/chat validates auth, payload, and match', async () => {
  const app = createApp({
    prismaClient: prisma,
    moderator: async () => ({ allowed: true, unavailable: false }),
  });
  const fan = await signupFan(app, 'val');

  const unauth = await request(app).post(`/api/matches/${MATCH_A}/chat`).send({ text: 'Hello' });
  assert.equal(unauth.status, 401);

  const empty = await request(app)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: '   ' });
  assert.equal(empty.status, 400);

  const notFound = await request(app)
    .post('/api/matches/no-match/chat')
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: 'Hello' });
  assert.equal(notFound.status, 404);
});

test('Rate limiter allows 5 messages per 10s, rejects 6th with 429, and resets after window', async () => {
  let now = 1_000_000;
  const limiter = createSlidingWindowLimiter({ maxRequests: 5, windowMs: 10_000, nowFn: () => now });
  const app = createApp({
    prismaClient: prisma,
    chatRateLimiter: limiter,
    moderator: async () => ({ allowed: true, unavailable: false }),
  });
  const fan = await signupFan(app, 'rate');

  for (let i = 1; i <= 5; i += 1) {
    const res = await request(app)
      .post(`/api/matches/${MATCH_A}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: `Msg ${i}` });
    assert.equal(res.status, 201);
  }

  const sixth = await request(app)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: 'Msg 6' });
  assert.equal(sixth.status, 429);

  // Advance clock past 10s window
  now += 10_001;
  const afterWindow = await request(app)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: 'Msg 7' });
  assert.equal(afterWindow.status, 201);

  const persisted = await prisma.chatMessage.count({ where: { matchId: MATCH_A } });
  assert.equal(persisted, 6);
});

test('AI moderation rejects abusive messages with 422 and fails closed on Gemini error/timeout', async () => {
  const rejectApp = createApp({
    prismaClient: prisma,
    moderator: async () => ({ allowed: false, unavailable: false, reason: 'Abusive language' }),
  });
  const fan = await signupFan(rejectApp, 'mod');

  const rejected = await request(rejectApp)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: 'abusive text' });
  assert.equal(rejected.status, 422);

  // Gemini API HTTP failure -> fail closed (503)
  const failModerator = createGeminiModerator({
    apiKey: 'fake-key',
    fetchFn: async () => ({ ok: false, status: 500 }),
  });
  const failApp = createApp({ prismaClient: prisma, moderator: failModerator });
  const failed = await request(failApp)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: 'hello' });
  assert.equal(failed.status, 503);

  // Gemini timeout -> fail closed (503)
  const timeoutModerator = createGeminiModerator({
    apiKey: 'fake-key',
    timeoutMs: 20,
    fetchFn: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    }),
  });
  const timeoutApp = createApp({ prismaClient: prisma, moderator: timeoutModerator });
  const timedOut = await request(timeoutApp)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ text: 'hello' });
  assert.equal(timedOut.status, 503);

  const persisted = await prisma.chatMessage.count({ where: { matchId: MATCH_A } });
  assert.equal(persisted, 0);
});

test('Accepted chat messages are broadcast via WebSocket to the same match only without secrets', async () => {
  const server = http.createServer();
  const wsHub = createWsHub({ server, prisma });
  const app = createApp({
    prismaClient: prisma,
    moderator: async () => ({ allowed: true, unavailable: false }),
    onChat: (matchId, payload) => wsHub.broadcastChat(matchId, payload),
  });
  server.on('request', app);

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    const fan = await signupFan(app, 'ws');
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

    const res = await request(app)
      .post(`/api/matches/${MATCH_A}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'What a shot!' });
    assert.equal(res.status, 201);

    await new Promise((r) => setTimeout(r, 150));

    assert.equal(clientA.msgs.length, 1);
    assert.equal(clientA.msgs[0].type, 'chat');
    assert.equal(clientA.msgs[0].text, 'What a shot!');
    assert.equal(clientA.msgs[0].senderName, 'Fan ws');
    assert.equal(clientA.msgs[0].email, undefined);
    assert.equal(clientA.msgs[0].passwordHash, undefined);
    assert.equal(clientB.msgs.length, 0);

    clientA.ws.close();
    clientB.ws.close();
  } finally {
    wsHub.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Admin users cannot submit fan chat (403)', async () => {
  const app = createApp({
    prismaClient: prisma,
    moderator: async () => ({ allowed: true, unavailable: false }),
  });

  const adminUser = await prisma.user.create({
    data: {
      email: 'm5-admin@example.com',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      name: 'Admin User',
      role: 'admin',
    },
  });

  const { default: jwt } = await import('jsonwebtoken');
  const env = (await import('../src/config/env.js')).loadEnv();
  const adminToken = jwt.sign({ sub: adminUser.id, role: 'admin' }, env.JWT_SECRET, { expiresIn: '1h' });

  const res = await request(app)
    .post(`/api/matches/${MATCH_A}/chat`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ text: 'Hello from admin' });
  assert.equal(res.status, 403);
});

test('Rate limiter tracks users independently and cleans up expired inactive entries', () => {
  let now = 1_000_000;
  const limiter = createSlidingWindowLimiter({ maxRequests: 5, windowMs: 10_000, nowFn: () => now });

  for (let i = 0; i < 5; i += 1) {
    assert.equal(limiter.consume('user-1').allowed, true);
  }
  assert.equal(limiter.consume('user-1').allowed, false);
  assert.equal(limiter.consume('user-2').allowed, true);
  assert.equal(limiter.size(), 2);

  // Advance past window; consuming for user-3 prunes inactive user-1 and user-2
  now += 10_001;
  assert.equal(limiter.consume('user-3').allowed, true);
  assert.equal(limiter.size(), 1);
});

test('Chat event arriving while WebSocket client is replaying is buffered and delivered', async () => {
  const server = http.createServer();
  let replayStartedResolve;
  const replayStarted = new Promise((r) => { replayStartedResolve = r; });

  const slowPrisma = {
    match: {
      findUnique: async (args) => prisma.match.findUnique(args),
    },
    ball: {
      findMany: async (args) => {
        replayStartedResolve();
        await new Promise((r) => setTimeout(r, 150));
        return prisma.ball.findMany(args);
      },
    },
  };
  const wsHub = createWsHub({ server, prisma: slowPrisma });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    const received = [];
    let firstMsgResolve;
    const firstMsg = new Promise((r) => { firstMsgResolve = r; });
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${MATCH_A}&since=0`);
    ws.on('message', (d) => {
      received.push(JSON.parse(d.toString()));
      firstMsgResolve();
    });

    await replayStarted;
    wsHub.broadcastChat(MATCH_A, {
      id: 'chat-during-replay',
      matchId: MATCH_A,
      text: 'Buffered chat!',
      senderName: 'Fan Replay',
      createdAt: new Date().toISOString(),
    });

    await Promise.race([
      firstMsg,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for buffered chat')), 3000)),
    ]);
    assert.equal(received.length, 1);
    assert.equal(received[0].type, 'chat');
    assert.equal(received[0].id, 'chat-during-replay');
    ws.close();
  } finally {
    wsHub.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
