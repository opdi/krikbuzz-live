import jwt from 'jsonwebtoken';

export function signAccessToken(userId, secret) {
  return jwt.sign({ sub: userId }, secret, {
    expiresIn: '7d',
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token, secret) {
  const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (!payload || typeof payload.sub !== 'string' || payload.sub.length === 0) {
    const error = new Error('Invalid token payload');
    error.name = 'JsonWebTokenError';
    throw error;
  }
  return payload.sub;
}
