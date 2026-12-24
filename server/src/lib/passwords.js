import bcrypt from 'bcryptjs';

const ROUNDS = 10;

// bcryptjs implements the bcrypt algorithm. Hashes use the standard $2a$/$2b$ format.
export function hashPassword(password) {
  return bcrypt.hash(password, ROUNDS);
}

export function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

// Used when the email does not exist, so login still spends time on a real bcrypt compare.
export const DUMMY_PASSWORD_HASH = bcrypt.hashSync('krikbuzz-dummy-timing', ROUNDS);
