import { Router } from 'express';
import { computeScoreboard, formatBall } from '../services/matchService.js';

export function createMatchesRouter({ prisma, requireAuth, requireRole, simulator }) {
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

  return router;
}
