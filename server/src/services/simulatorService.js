import { recordBall } from './matchService.js';

const BATSMEN = ['R. Sharma', 'V. Kohli', 'S. Yadav', 'H. Pandya', 'R. Jadeja'];
const BOWLERS = ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa'];

const DELIVERY_OUTCOMES = [
  { batterRuns: 0, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false, weight: 25 },
  { batterRuns: 1, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false, weight: 30 },
  { batterRuns: 2, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false, weight: 12 },
  { batterRuns: 4, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false, weight: 12 },
  { batterRuns: 6, extras: 0, extraType: 'NONE', isLegal: true, isWicket: false, weight: 6 },
  { batterRuns: 0, extras: 0, extraType: 'NONE', isLegal: true, isWicket: true, wicketType: 'CAUGHT', weight: 5 },
  { batterRuns: 0, extras: 1, extraType: 'WIDE', isLegal: false, isWicket: false, weight: 6 },
  { batterRuns: 1, extras: 1, extraType: 'NO_BALL', isLegal: false, isWicket: false, weight: 4 },
];

export function pickRandomOutcome(rng = Math.random) {
  const totalWeight = DELIVERY_OUTCOMES.reduce((sum, o) => sum + o.weight, 0);
  let roll = rng() * totalWeight;
  for (const outcome of DELIVERY_OUTCOMES) {
    roll -= outcome.weight;
    if (roll <= 0) return outcome;
  }
  return DELIVERY_OUTCOMES[0];
}

/**
 * Compute next (innings, over, ballInOver) from existing balls in the match.
 * Overs are 1-indexed (Over 1 = legal balls 1..6).
 * Wides and no-balls do not increment legal ball count.
 */
export function computeNextDeliveryPosition(existingBalls, maxOversPerInnings = 20) {
  const currentInnings = existingBalls.length > 0
    ? existingBalls[existingBalls.length - 1].innings
    : 1;

  const inningsBalls = existingBalls.filter((b) => b.innings === currentInnings);
  const legalCount = inningsBalls.filter((b) => b.isLegal).length;
  const wickets = inningsBalls.filter((b) => b.isWicket).length;

  let innings = currentInnings;
  let effectiveLegalCount = legalCount;

  if (legalCount >= maxOversPerInnings * 6 || wickets >= 10) {
    innings = currentInnings === 1 ? 2 : 1;
    effectiveLegalCount = 0;
  }

  return {
    innings,
    legalCountBefore: effectiveLegalCount,
  };
}

export function buildDeliveryFromOutcome({ innings, legalCountBefore, outcome, seqHint = 0 }) {
  const nextLegalCount = outcome.isLegal ? legalCountBefore + 1 : legalCountBefore;
  const over = outcome.isLegal
    ? Math.floor((nextLegalCount - 1) / 6) + 1
    : Math.floor(legalCountBefore / 6) + 1;
  const ballInOver = outcome.isLegal
    ? ((nextLegalCount - 1) % 6) + 1
    : (legalCountBefore % 6) + 1;

  const totalRuns = outcome.batterRuns + outcome.extras;
  const batsman = BATSMEN[seqHint % BATSMEN.length];
  const bowler = BOWLERS[Math.floor(seqHint / 6) % BOWLERS.length];

  return {
    innings,
    over,
    ballInOver,
    batterRuns: outcome.batterRuns,
    extras: outcome.extras,
    extraType: outcome.extraType,
    totalRuns,
    isWicket: outcome.isWicket,
    wicketType: outcome.wicketType ?? null,
    isLegal: outcome.isLegal,
    batsman,
    bowler,
  };
}

export function createSimulatorManager({ prisma, onBall }) {
  const activeSimulators = new Map();

  async function generateAndPersistNextBall(matchId, forcedOutcome = null) {
    const existingBalls = await prisma.ball.findMany({
      where: { matchId },
      orderBy: { seq: 'asc' },
      select: { seq: true, innings: true, isLegal: true, isWicket: true },
    });

    const { innings, legalCountBefore } = computeNextDeliveryPosition(existingBalls);
    const outcome = forcedOutcome ?? pickRandomOutcome();
    const delivery = buildDeliveryFromOutcome({
      innings,
      legalCountBefore,
      outcome,
      seqHint: existingBalls.length,
    });

    const ball = await recordBall(prisma, matchId, delivery);
    if (onBall) {
      onBall(matchId, ball);
    }
    return ball;
  }

  function startSimulator(matchId, { intervalMs = 2500 } = {}) {
    if (activeSimulators.has(matchId)) {
      return { started: false, alreadyRunning: true };
    }

    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        await generateAndPersistNextBall(matchId);
      } catch (err) {
        console.error(`Simulator error for ${matchId}:`, err?.message ?? err);
      } finally {
        inFlight = false;
      }
    }, intervalMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    activeSimulators.set(matchId, { timer });
    return { started: true, alreadyRunning: false };
  }

  function stopSimulator(matchId) {
    const entry = activeSimulators.get(matchId);
    if (!entry) return false;
    clearInterval(entry.timer);
    activeSimulators.delete(matchId);
    return true;
  }

  function stopAll() {
    for (const matchId of activeSimulators.keys()) {
      stopSimulator(matchId);
    }
  }

  function isRunning(matchId) {
    return activeSimulators.has(matchId);
  }

  return {
    generateAndPersistNextBall,
    startSimulator,
    stopSimulator,
    stopAll,
    isRunning,
  };
}
