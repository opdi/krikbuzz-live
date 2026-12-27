import { Router } from 'express';
import { z } from 'zod';
import { computeScoreboard, formatBall, withMatchLock } from '../services/matchService.js';
import { getMatchLeaderboard } from '../services/predictionService.js';

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message text is required').max(500, 'Message text must be at most 500 characters'),
});

const askSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(300, 'Question must be at most 300 characters'),
});

export function createMatchesRouter({
  prisma,
  requireAuth,
  requireRole,
  simulator,
  chatRateLimiter,
  moderator,
  onChat,
  askService,
}) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const matches = await prisma.match.findMany({
        orderBy: { createdAt: 'asc' },
        include: {
          balls: {
            orderBy: { seq: 'asc' },
          },
        },
      });

      const result = matches.map((m) => ({
        id: m.id,
        title: m.title,
        teamA: m.teamA,
        teamB: m.teamB,
        status: m.status,
        currentInnings: m.currentInnings,
        createdAt: m.createdAt,
        scoreboard: computeScoreboard(m.balls, m.currentInnings),
      }));

      return res.status(200).json({ matches: result });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/balls', async (req, res, next) => {
    try {
      const { id } = req.params;
      const sinceRaw = req.query.since ?? '0';

      if (!/^\d+$/.test(String(sinceRaw))) {
        return res.status(400).json({
          error: 'Validation failed',
          details: ['since: must be a non-negative integer'],
        });
      }

      const since = Number(sinceRaw);
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const balls = await prisma.ball.findMany({
        where: {
          matchId: id,
          seq: { gt: since },
        },
        orderBy: { seq: 'asc' },
      });

      return res.status(200).json({ balls: balls.map(formatBall) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      const { id } = req.params;
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const ball = await simulator.generateAndPersistNextBall(id);
      return res.status(200).json({ ball });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/predictions', requireAuth, requireRole('fan'), async (req, res, next) => {
    try {
      const { id } = req.params;
      const parsed = predictionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        });
      }

      const { innings, over, bucket } = parsed.data;

      // Serialize against recordBall() using the per-match in-process lock
      // (single-instance deployment limitation).
      const outcome = await withMatchLock(id, async () => {
        const match = await prisma.match.findUnique({ where: { id } });
        if (!match) {
          return { status: 404, body: { error: 'Match not found' } };
        }
        if (match.status === 'COMPLETED') {
          return { status: 409, body: { error: 'Match has already completed; predictions are closed' } };
        }

        const balls = await prisma.ball.findMany({
          where: { matchId: id },
          orderBy: { seq: 'asc' },
          select: { innings: true, over: true, isLegal: true, isWicket: true },
        });

        let activeInnings = match.currentInnings;
        let nextEligibleOver = 1;

        if (balls.length > 0) {
          const lastBallInnings = balls[balls.length - 1].innings;
          activeInnings = Math.max(match.currentInnings, lastBallInnings);
          const inningsBalls = balls.filter((b) => b.innings === activeInnings);
          const legalCount = inningsBalls.filter((b) => b.isLegal).length;
          const wickets = inningsBalls.filter((b) => b.isWicket).length;
          const inningsEnded = legalCount >= 120 || wickets >= 10;

          if (inningsEnded) {
            if (activeInnings >= 2) {
              return { status: 409, body: { error: 'Match innings have ended; predictions are closed' } };
            }
            activeInnings += 1;
            nextEligibleOver = 1;
          } else {
            const maxStartedOver = inningsBalls.reduce((max, b) => Math.max(max, b.over), 0);
            nextEligibleOver = maxStartedOver + 1;
          }
        }

        if (innings < activeInnings) {
          return { status: 409, body: { error: 'Innings has already ended; predictions are locked' } };
        }
        if (innings > activeInnings) {
          return { status: 409, body: { error: `Predictions are only open for innings ${activeInnings}, over ${nextEligibleOver}` } };
        }
        if (over < nextEligibleOver) {
          return { status: 409, body: { error: 'Over has already started; predictions are locked' } };
        }
        if (over > nextEligibleOver) {
          return { status: 409, body: { error: `Predictions are only open for the next upcoming over (over ${nextEligibleOver})` } };
        }

        try {
          const prediction = await prisma.prediction.create({
            data: {
              userId: req.user.id,
              matchId: id,
              innings,
              over,
              bucket,
            },
          });
          return { status: 201, body: { prediction } };
        } catch (err) {
          if (err?.code === 'P2002') {
            return { status: 409, body: { error: 'Prediction already submitted for this over' } };
          }
          throw err;
        }
      });

      return res.status(outcome.status).json(outcome.body);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
    try {
      const { id } = req.params;
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const predictions = await prisma.prediction.findMany({
        where: { matchId: id, userId: req.user.id },
        orderBy: [{ innings: 'asc' }, { over: 'asc' }],
      });

      return res.status(200).json({ matchId: id, predictions });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/leaderboard', async (req, res, next) => {
    try {
      const { id } = req.params;
      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const leaderboard = await getMatchLeaderboard(prisma, id);
      return res.status(200).json({ matchId: id, leaderboard });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/chat', requireAuth, requireRole('fan'), async (req, res, next) => {
    try {
      const { id } = req.params;
      const parsed = chatSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        });
      }

      const match = await prisma.match.findUnique({ where: { id } });
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      if (chatRateLimiter) {
        const rate = chatRateLimiter.consume(req.user.id);
        if (!rate.allowed) {
          return res.status(429).json({
            error: 'Rate limit exceeded: maximum 5 messages per 10 seconds',
            retryAfterMs: rate.retryAfterMs,
          });
        }
      }

      if (!moderator) {
        return res.status(503).json({ error: 'Moderation service unavailable' });
      }

      const modResult = await moderator(parsed.data.text);
      if (!modResult.allowed) {
        const status = modResult.unavailable ? 503 : 422;
        return res.status(status).json({
          error: modResult.reason ?? 'Message rejected by moderation',
        });
      }

      const saved = await prisma.chatMessage.create({
        data: {
          matchId: id,
          userId: req.user.id,
          text: parsed.data.text,
        },
        include: {
          user: { select: { name: true } },
        },
      });

      const chatPayload = {
        id: saved.id,
        matchId: saved.matchId,
        text: saved.text,
        senderName: saved.user.name,
        createdAt: saved.createdAt,
      };

      if (onChat) {
        onChat(id, chatPayload);
      }

      return res.status(201).json({ message: chatPayload });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/ask', requireAuth, async (req, res, next) => {
    try {
      const { id } = req.params;
      const parsed = askSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        });
      }

      if (!askService) {
        return res.status(503).json({ error: 'AI service unavailable' });
      }

      const result = await askService.askMatch(id, parsed.data.question);
      if (result.notFound) {
        return res.status(404).json({ error: 'Match not found' });
      }
      if (result.unavailable) {
        return res.status(503).json({ error: result.error ?? 'AI service unavailable' });
      }

      return res.status(200).json({ answer: result.answer });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
