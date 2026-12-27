const BUCKETS = ['0-5', '6-10', '11+'];

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) {
    return { points: 10, outcome: 'EXACT', actualBucket };
  }

  const predIdx = BUCKETS.indexOf(predictedBucket);
  const actualIdx = BUCKETS.indexOf(actualBucket);
  if (predIdx !== -1 && actualIdx !== -1 && Math.abs(predIdx - actualIdx) === 1) {
    return { points: 3, outcome: 'NEAR', actualBucket };
  }

  return { points: 0, outcome: 'WRONG', actualBucket };
}

/**
 * Score all unresolved predictions for a completed or innings-ended over.
 * Idempotent: only updates predictions where isResolved === false.
 * If inningsEnded is true and no balls were bowled in the over, awards 0 points
 * so predictions for overs that never occurred do not remain pending forever.
 */
export async function resolveOverPredictions(prisma, matchId, innings, over, { inningsEnded = false } = {}) {
  return prisma.$transaction(async (tx) => {
    const overBalls = await tx.ball.findMany({
      where: { matchId, innings, over },
      select: { totalRuns: true, isLegal: true },
    });

    const legalCount = overBalls.filter((b) => b.isLegal).length;
    if (legalCount < 6 && !inningsEnded) {
      return { resolved: 0, reason: 'OVER_INCOMPLETE' };
    }

    const pending = await tx.prediction.findMany({
      where: { matchId, innings, over, isResolved: false },
    });

    if (overBalls.length === 0) {
      let resolvedCount = 0;
      for (const pred of pending) {
        const updated = await tx.prediction.updateMany({
          where: { id: pred.id, isResolved: false },
          data: { pointsAwarded: 0, isResolved: true },
        });
        resolvedCount += updated.count;
      }
      return { resolved: resolvedCount, totalOverRuns: 0, neverOccurred: true };
    }

    const totalOverRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
    let resolvedCount = 0;
    for (const pred of pending) {
      const { points } = scorePrediction(pred.bucket, totalOverRuns);
      const updated = await tx.prediction.updateMany({
        where: { id: pred.id, isResolved: false },
        data: { pointsAwarded: points, isResolved: true },
      });
      resolvedCount += updated.count;
    }

    return { resolved: resolvedCount, totalOverRuns };
  });
}

/**
 * Resolve any remaining unresolved predictions for an innings that has ended
 * (e.g., partial final over + any future overs in that innings that will never occur).
 */
export async function resolveEndedInningsPredictions(prisma, matchId, innings, lastOver) {
  await resolveOverPredictions(prisma, matchId, innings, lastOver, { inningsEnded: true });

  const futureUnresolved = await prisma.prediction.findMany({
    where: { matchId, innings, over: { gt: lastOver }, isResolved: false },
    select: { over: true },
    distinct: ['over'],
  });

  for (const row of futureUnresolved) {
    await resolveOverPredictions(prisma, matchId, innings, row.over, { inningsEnded: true });
  }
}

export async function getMatchLeaderboard(prisma, matchId) {
  const predictions = await prisma.prediction.findMany({
    where: { matchId },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
  });

  const byUser = new Map();
  for (const p of predictions) {
    let entry = byUser.get(p.userId);
    if (!entry) {
      entry = {
        userId: p.userId,
        name: p.user.name,
        points: 0,
        exactCount: 0,
        nearCount: 0,
        predictionsCount: 0,
      };
      byUser.set(p.userId, entry);
    }
    entry.predictionsCount += 1;
    if (p.isResolved) {
      entry.points += p.pointsAwarded;
      if (p.pointsAwarded === 10) entry.exactCount += 1;
      else if (p.pointsAwarded === 3) entry.nearCount += 1;
    }
  }

  return Array.from(byUser.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.exactCount !== a.exactCount) return b.exactCount - a.exactCount;
    if (b.nearCount !== a.nearCount) return b.nearCount - a.nearCount;
    return a.name.localeCompare(b.name);
  });
}
