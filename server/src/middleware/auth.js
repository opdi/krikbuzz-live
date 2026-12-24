import { verifyAccessToken } from '../lib/tokens.js';

const userSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
};

export function createAuthMiddleware({ prisma, jwtSecret }) {
  async function requireAuth(req, res, next) {
    const header = req.headers.authorization;
    if (!header) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    try {
      const userId = verifyAccessToken(match[1], jwtSecret);
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: userSelect,
      });
      if (!user) {
        return res.status(401).json({ error: 'Invalid or expired token' });
      }
      req.user = user;
      return next();
    } catch (err) {
      if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Invalid or expired token' });
      }
      return next(err);
    }
  }

  function requireRole(...roles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'Admin access required' });
      }
      return next();
    };
  }

  return { requireAuth, requireRole };
}
