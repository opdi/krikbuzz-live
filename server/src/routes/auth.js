import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../lib/passwords.js';
import { signAccessToken } from '../lib/tokens.js';
import { toPublicUser } from '../lib/userView.js';

const emailSchema = z
  .string()
  .trim()
  .email('Email must be valid')
  .max(254)
  .transform((value) => value.toLowerCase());

const signupSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(72, 'Password must be at most 72 characters'),
    name: z.string().trim().min(1, 'Name is required').max(80, 'Name must be at most 80 characters'),
  })
  .strict();

const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required').max(72, 'Password must be at most 72 characters'),
  })
  .strict();

function sendValidationError(res, parsed) {
  return res.status(400).json({
    error: 'Validation failed',
    details: parsed.error.issues.map((issue) => {
      const path = issue.path.join('.') || 'body';
      return `${path}: ${issue.message}`;
    }),
  });
}

export function createAuthRouter({ prisma, jwtSecret, requireAuth }) {
  const router = Router();

  router.post('/signup', async (req, res, next) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendValidationError(res, parsed);
    }

    const { email, password, name } = parsed.data;

    try {
      const passwordHash = await hashPassword(password);
      // Role is hardcoded. The request schema rejects a role field, and this write cannot assign admin.
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          name,
          role: 'fan',
        },
        select: { id: true, email: true, name: true, role: true },
      });

      return res.status(201).json({
        token: signAccessToken(user.id, jwtSecret),
        user: toPublicUser(user),
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return res.status(409).json({ error: 'Email already registered' });
      }
      return next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendValidationError(res, parsed);
    }

    const { email, password } = parsed.data;

    try {
      const user = await prisma.user.findUnique({ where: { email } });
      const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
      if (!user || !passwordOk) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      return res.status(200).json({
        token: signAccessToken(user.id, jwtSecret),
        user: toPublicUser(user),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    return res.status(200).json({ user: toPublicUser(req.user) });
  });

  return router;
}
