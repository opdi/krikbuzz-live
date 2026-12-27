import { resolveOverPredictions, resolveEndedInningsPredictions } from './predictionService.js';

const matchLocks = new Map();

/**
 * Serialize async operations per matchId to prevent concurrent sequence races.
 */
export function withMatchLock(matchId, fn) {
  const prev = matchLocks.get(matchId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  matchLocks.set(matchId, next.catch(() => {}));
  return next;
}

/**
 * Compute scoreboard stats from persisted balls for a given innings.
 * Overs use 1-indexed convention in ball records, and display as "completedOvers.ballsInCurrentOver"
 * based strictly on legal deliveries.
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

export function formatBall(ball) {
  return {
    id: ball.id,
    matchId: ball.matchId,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ballInOver,
    ballInOver: ball.ballInOver,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    isLegal: ball.isLegal,
    batsman: ball.batsman,
    bowler: ball.bowler,
    commentary: ball.commentary,
    createdAt: ball.createdAt,
  };
}

export async function ensureDemoMatch(prisma) {
  return prisma.match.upsert({
    where: { id: 'demo' },
    update: {},
    create: {
      id: 'demo',
      title: 'India vs Australia — Demo T20',
      teamA: 'IND',
      teamB: 'AUS',
      status: 'LIVE',
      currentInnings: 1,
    },
  });
}

/**
 * Atomically allocate the next sequence number for a match and persist the ball.
 */
export async function recordBall(prisma, matchId, delivery) {
  return withMatchLock(matchId, async () => {
    const created = await prisma.$transaction(async (tx) => {
      const last = await tx.ball.findFirst({
        where: { matchId },
        orderBy: { seq: 'desc' },
        select: { seq: true },
      });
      const nextSeq = (last?.seq ?? 0) + 1;

      return tx.ball.create({
        data: {
          matchId,
          seq: nextSeq,
          innings: delivery.innings,
          over: delivery.over,
          ballInOver: delivery.ballInOver,
          batterRuns: delivery.batterRuns,
          extras: delivery.extras,
          extraType: delivery.extraType,
          totalRuns: delivery.totalRuns,
          isWicket: delivery.isWicket,
          wicketType: delivery.wicketType ?? null,
          isLegal: delivery.isLegal,
          batsman: delivery.batsman,
          bowler: delivery.bowler,
          commentary: delivery.commentary ?? null,
        },
      });
    });

    const formatted = formatBall(created);

    // Resolve predictions on over completion or innings end (all-out / 20 overs)
    const inningsBalls = await prisma.ball.findMany({
      where: { matchId, innings: created.innings },
      select: { isLegal: true, isWicket: true },
    });
    const legalInInnings = inningsBalls.filter((b) => b.isLegal).length;
    const wicketsInInnings = inningsBalls.filter((b) => b.isWicket).length;
    const inningsEnded = legalInInnings >= 120 || wicketsInInnings >= 10;

    if (created.isLegal && created.ballInOver === 6) {
      await resolveOverPredictions(prisma, matchId, created.innings, created.over);
    }
    if (inningsEnded) {
      await resolveEndedInningsPredictions(prisma, matchId, created.innings, created.over);
    }

    return formatted;
  });
}
