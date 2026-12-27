import express from 'express';
import cors from 'cors';
import { loadEnv } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { createAuthMiddleware } from './middleware/auth.js';
import healthRouter from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import { createAdminRouter } from './routes/admin.js';
import { createMatchesRouter } from './routes/matches.js';
import { createSlidingWindowLimiter } from './services/rateLimitService.js';
import { createGeminiModerator } from './services/moderationService.js';
import { createAskService } from './services/askService.js';
import { createAiProvider } from './services/aiProvider.js';

export function createApp({
  clientOrigin,
  env,
  prismaClient,
  simulator,
  chatRateLimiter,
  moderator,
  onChat,
  askService,
} = {}) {
  const resolvedEnv = env ?? loadEnv();
  const db = prismaClient ?? prisma;
  const resolvedLimiter = chatRateLimiter ?? createSlidingWindowLimiter({ maxRequests: 5, windowMs: 10_000 });
  const aiProvider = createAiProvider({ env: resolvedEnv });
  const resolvedModerator = moderator ?? createGeminiModerator({ aiProvider });
  const resolvedAskService = askService ?? createAskService({ prisma: db, aiProvider });
  const app = express();
  const { requireAuth, requireRole } = createAuthMiddleware({
    prisma: db,
    jwtSecret: resolvedEnv.JWT_SECRET,
  });

  app.use(cors({
    origin: clientOrigin ?? resolvedEnv.CLIENT_ORIGIN,
    credentials: true,
  }));
  app.use(express.json());

  app.use('/api', healthRouter);
  app.use('/api/auth', createAuthRouter({
    prisma: db,
    jwtSecret: resolvedEnv.JWT_SECRET,
    requireAuth,
  }));
  app.use('/api/admin', createAdminRouter({ requireAuth, requireRole }));
  app.use('/api/matches', createMatchesRouter({
    prisma: db,
    requireAuth,
    requireRole,
    simulator,
    chatRateLimiter: resolvedLimiter,
    moderator: resolvedModerator,
    onChat,
    askService: resolvedAskService,
  }));

  app.use((err, _req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: 'Validation failed',
        details: ['body: Request body must be valid JSON'],
      });
    }
    console.error(`Unhandled error: ${err?.name ?? 'Error'}`);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
