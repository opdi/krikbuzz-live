import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '../src/lib/prisma.js';
import { createApp } from '../src/app.js';
import { createSimulatorManager } from '../src/services/simulatorService.js';
import { resolveOverPredictions, resolveEndedInningsPredictions } from '../src/services/predictionService.js';

const TEST_MATCH_ID = 'test-match-m4';

async function cleanup() {
  await prisma.prediction.deleteMany({ where: { matchId: TEST_MATCH_ID } });
  await prisma.ball.deleteMany({ where: { matchId: TEST_MATCH_ID } });
  await prisma.match.deleteMany({ where: { id: TEST_MATCH_ID } });
  await prisma.user.deleteMany({
    where: { email: { startsWith: 'm4-' } },
  });
}

async function signupFan(app, suffix) {
  const res = await request(app)
    .post('/api/auth/signup')
    .send({
      email: `m4-fan-${suffix}@example.com`,
      password: 'Password123!',
      name: `Fan ${suffix}`,
    });
  assert.equal(res.status, 201);
  return res.body;
}

beforeEach(async () => {
  await cleanup();
  await prisma.match.create({
    data: {
      id: TEST_MATCH_ID,
      title: 'Test Match M4',
      teamA: 'IND',
      teamB: 'AUS',
      status: 'LIVE',
      currentInnings: 1,
    },
  });
});

after(async () => {
  await cleanup();
  await prisma.$disconnect();
});

test('POST /api/matches/:id/predictions requires fan auth and validates payload', async () => {
  const app = createApp({ prismaClient: prisma });
  const fan = await signupFan(app, 'auth');

  const unauth = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .send({ innings: 1, over: 1, bucket: '6-10' });
  assert.equal(unauth.status, 401);

  const badBucket = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 1, bucket: '20+' });
  assert.equal(badBucket.status, 400);

  const notFound = await request(app)
    .post('/api/matches/no-such-match/predictions')
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 1, bucket: '6-10' });
  assert.equal(notFound.status, 404);
});

test('Duplicate and concurrent predictions for the same over are rejected with 409', async () => {
  const app = createApp({ prismaClient: prisma });
  const fan = await signupFan(app, 'dup');

  const [r1, r2] = await Promise.all([
    request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' }),
    request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' }),
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [201, 409]);
});

test('Predictions lock when over starts or innings changes', async () => {
  const app = createApp({ prismaClient: prisma });
  const sim = createSimulatorManager({ prisma });
  const fan = await signupFan(app, 'lock');

  // Start over 1
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });

  const late = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 1, bucket: '0-5' });
  assert.equal(late.status, 409);

  // Over 2 is still upcoming
  const ok = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 2, bucket: '6-10' });
  assert.equal(ok.status, 201);
});

test('Scoring awards 10/3/0 points, includes wides/no-balls, ignores incomplete overs, and is idempotent', async () => {
  const app = createApp({ prismaClient: prisma });
  const sim = createSimulatorManager({ prisma });

  const fanExact = await signupFan(app, 'exact'); // predicts 6-10
  const fanNear = await signupFan(app, 'near');   // predicts 0-5 (adjacent to 6-10)
  const fanZero = await signupFan(app, 'zero');   // predicts 11+ (wrong? wait: 11+ is adjacent to 6-10! So let's test 0-5 vs 11+)

  await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fanExact.token}`)
    .send({ innings: 1, over: 1, bucket: '6-10' });

  await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fanNear.token}`)
    .send({ innings: 1, over: 1, bucket: '0-5' });

  await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fanZero.token}`)
    .send({ innings: 1, over: 1, bucket: '11+' });

  // Bowl 1 wide (1 run) + 1 no-ball (2 runs) + 5 legal balls (1 run each = 5) -> 8 runs, incomplete over
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 0, extras: 1, extraType: 'WIDE', isLegal: false, isWicket: false,
  });
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 1, extras: 1, extraType: 'NO_BALL', isLegal: false, isWicket: false,
  });
  for (let i = 0; i < 5; i += 1) {
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    });
  }

  // Incomplete over must not be scored
  const incompleteRes = await resolveOverPredictions(prisma, TEST_MATCH_ID, 1, 1);
  assert.equal(incompleteRes.resolved, 0);

  // 6th legal ball: 4 runs -> total over runs = 1 + 2 + 5 + 4 = 12 (bucket "11+")
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 4, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
  });

  // Repeated scoring attempt must not double-score
  const repeatRes = await resolveOverPredictions(prisma, TEST_MATCH_ID, 1, 1);
  assert.equal(repeatRes.resolved, 0);

  const lbRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/leaderboard`);
  assert.equal(lbRes.status, 200);
  const lb = lbRes.body.leaderboard;
  assert.equal(lb.length, 3);

  // fanZero predicted 11+ -> 10 pts; fanExact predicted 6-10 (adjacent to 11+) -> 3 pts; fanNear predicted 0-5 -> 0 pts
  assert.equal(lb[0].userId, fanZero.user.id);
  assert.equal(lb[0].points, 10);
  assert.equal(lb[1].userId, fanExact.user.id);
  assert.equal(lb[1].points, 3);
  assert.equal(lb[2].userId, fanNear.user.id);
  assert.equal(lb[2].points, 0);
  assert.equal(lb[0].passwordHash, undefined);
});

test('Leaderboard returns empty array for match with no predictions', async () => {
  const app = createApp({ prismaClient: prisma });
  const res = await request(app).get(`/api/matches/${TEST_MATCH_ID}/leaderboard`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.leaderboard, []);
});

test('Rejects arbitrary future overs, old innings, completed matches, and serializes races with recordBall', async () => {
  const app = createApp({ prismaClient: prisma });
  const sim = createSimulatorManager({ prisma });
  const fan = await signupFan(app, 'rules');

  // Arbitrary future over (over 5 when next eligible is 1) -> 409
  const futureRes = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 5, bucket: '6-10' });
  assert.equal(futureRes.status, 409);

  // Race prediction for over 1 against ball 1 of over 1
  const [predRace, ballRace] = await Promise.all([
    request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' }),
    sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false,
    }),
  ]);
  assert.equal(ballRace.seq, 1);
  assert.ok([201, 409].includes(predRace.status));

  // Move match to innings 2 -> old innings 1 is rejected with 409
  await prisma.match.update({ where: { id: TEST_MATCH_ID }, data: { currentInnings: 2 } });
  const oldInningsRes = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 2, bucket: '6-10' });
  assert.equal(oldInningsRes.status, 409);

  // Completed match -> 409
  await prisma.match.update({ where: { id: TEST_MATCH_ID }, data: { status: 'COMPLETED' } });
  const completedRes = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 2, over: 1, bucket: '6-10' });
  assert.equal(completedRes.status, 409);
});

test('Partial-over innings end (all-out) resolves partial over idempotently and updates leaderboard', async () => {
  const app = createApp({ prismaClient: prisma });
  const sim = createSimulatorManager({ prisma });
  const fan = await signupFan(app, 'partial');

  // Bowl ball 1 of over 1 so over 2 becomes the next eligible over
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 0, extras: 0, extraType: 'NONE', isLegal: true, isWicket: true, wicketType: 'BOWLED',
  });

  // Predict over 2 (bucket 6-10)
  const predRes = await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fan.token}`)
    .send({ innings: 1, over: 2, bucket: '6-10' });
  assert.equal(predRes.status, 201);

  // Bowl remaining 5 legal balls in over 1 (5 wickets -> total 6 wickets)
  for (let i = 0; i < 5; i += 1) {
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 0, extras: 0, extraType: 'NONE', isLegal: true, isWicket: true, wicketType: 'BOWLED',
    });
  }
  // Wait — 6 wickets in over 1. Bowl 3 more wickets in over 2 (total 9), then 10th wicket on ball 4 of over 2 with 6 runs total
  for (let i = 0; i < 3; i += 1) {
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 2, extras: 0, extraType: 'NONE', isLegal: true, isWicket: true, wicketType: 'BOWLED',
    });
  }
  await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
    batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: true, wicketType: 'CAUGHT',
  });

  // Total in partial over 2 = 7 runs (bucket "6-10") -> 10 pts
  const repeat = await resolveOverPredictions(prisma, TEST_MATCH_ID, 1, 2, { inningsEnded: true });
  assert.equal(repeat.resolved, 0);

  const lbRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/leaderboard`);
  assert.equal(lbRes.status, 200);
  assert.equal(lbRes.body.leaderboard.length, 1);
  assert.equal(lbRes.body.leaderboard[0].points, 10);
});

test('GET /api/matches/:id/predictions/me returns only the authenticated user predictions', async () => {
  const app = createApp({ prismaClient: prisma });
  const fanA = await signupFan(app, 'me-a');
  const fanB = await signupFan(app, 'me-b');

  const unauth = await request(app).get(`/api/matches/${TEST_MATCH_ID}/predictions/me`);
  assert.equal(unauth.status, 401);

  await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fanA.token}`)
    .send({ innings: 1, over: 1, bucket: '0-5' });

  await request(app)
    .post(`/api/matches/${TEST_MATCH_ID}/predictions`)
    .set('Authorization', `Bearer ${fanB.token}`)
    .send({ innings: 1, over: 1, bucket: '11+' });

  const resA = await request(app)
    .get(`/api/matches/${TEST_MATCH_ID}/predictions/me`)
    .set('Authorization', `Bearer ${fanA.token}`);
  assert.equal(resA.status, 200);
  assert.equal(resA.body.predictions.length, 1);
  assert.equal(resA.body.predictions[0].bucket, '0-5');
});

test('Unresolved prediction for a future over that never occurs settles to 0 points idempotently when innings ends', async () => {
  const app = createApp({ prismaClient: prisma });
  const sim = createSimulatorManager({ prisma });
  const fan = await signupFan(app, 'never-occurred');

  // Create an unresolved prediction for future over 3 directly in DB
  await prisma.prediction.create({
    data: {
      userId: fan.user.id,
      matchId: TEST_MATCH_ID,
      innings: 1,
      over: 3,
      bucket: '0-5',
    },
  });

  // End innings 1 all-out in over 2 (6 balls in over 1 + 4 balls in over 2 = 10 wickets)
  for (let i = 0; i < 10; i += 1) {
    await sim.generateAndPersistNextBall(TEST_MATCH_ID, {
      batterRuns: 0, extras: 0, extraType: 'NONE', isLegal: true, isWicket: true, wicketType: 'BOWLED',
    });
  }

  const pred = await prisma.prediction.findUnique({
    where: {
      userId_matchId_innings_over: {
        userId: fan.user.id,
        matchId: TEST_MATCH_ID,
        innings: 1,
        over: 3,
      },
    },
  });
  assert.equal(pred.isResolved, true);
  assert.equal(pred.pointsAwarded, 0);

  // Run resolver again -> remains idempotent
  await resolveEndedInningsPredictions(prisma, TEST_MATCH_ID, 1, 2);
  const predAfter = await prisma.prediction.findUnique({ where: { id: pred.id } });
  assert.equal(predAfter.isResolved, true);
  assert.equal(predAfter.pointsAwarded, 0);
});
