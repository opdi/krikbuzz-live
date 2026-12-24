import { Router } from 'express';
import { toPublicUser } from '../lib/userView.js';

export function createAdminRouter({ requireAuth, requireRole }) {
  const router = Router();

  router.get('/session', requireAuth, requireRole('admin'), (req, res) => {
    return res.status(200).json({ user: toPublicUser(req.user) });
  });

  return router;
}
