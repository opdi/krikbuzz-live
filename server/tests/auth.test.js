import { randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { prisma } from '../src/lib/prisma.js';
import { hashPassword, verifyPassword } from '../src/lib/passwords.js';

const env = loadEnv();
const app = createApp({ env });

function testEmail() {
  return `auth-test-${randomUUID()}@example.com`;
}

test.after(async () => {
  await prisma.user.deleteMany({
    where: { email: { startsWith: 'auth-test-' } },
  });
  await prisma.$disconnect();
});

test('POST /api/auth/signup creates a fan and stores a bcrypt hash', async () => {
  const email = testEmail();
  const password = 'correct-horse-battery';
  const res = await request(app).post('/api/auth/signup').send({
    email,
    password,
    name: 'Test Fan',
  });

  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.body).sort(), ['token', 'user']);
  assert.equal(typeof res.body.token, 'string');
  assert.equal(res.body.token.split('.').length, 3);
  assert.deepEqual(res.body.user, {
    id: res.body.user.id,
    email,
    name: 'Test Fan',
    role: 'fan',
  });
  assert.equal(Object.hasOwn(res.body.user, 'passwordHash'), false);
  assert.equal(JSON.stringify(res.body).includes(password), false);

  const row = await prisma.user.findUnique({ where: { email } });
  assert.ok(row);
  assert.equal(row.role, 'fan');
  assert.notEqual(row.passwordHash, password);
  assert.match(row.passwordHash, /^\$2[ab]\$/);
  assert.equal(await verifyPassword(password, row.passwordHash), true);

  const payload = jwt.verify(res.body.token, env.JWT_SECRET, { algorithms: ['HS256'] });
  assert.equal(payload.sub, row.id);
  assert.equal(payload.role, undefined);
});

test('POST /api/auth/signup rejects a client-supplied admin role', async () => {
  const email = testEmail();
  const res = await request(app).post('/api/auth/signup').send({
    email,
    password: 'password123',
    name: 'Not Admin',
    role: 'admin',
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'Validation failed');
  assert.ok(res.body.details.some((detail) => detail.includes('role')));
  assert.equal(await prisma.user.findUnique({ where: { email } }), null);
});

test('POST /api/auth/signup returns 409 for a duplicate email', async () => {
  const email = testEmail();
  const body = { email, password: 'password123', name: 'First Fan' };
  const first = await request(app).post('/api/auth/signup').send(body);
  assert.equal(first.status, 201);

  const second = await request(app).post('/api/auth/signup').send({
    ...body,
    email: email.toUpperCase(),
    name: 'Second Fan',
  });
  assert.equal(second.status, 409);
  assert.deepEqual(second.body, { error: 'Email already registered' });

  const count = await prisma.user.count({ where: { email } });
  assert.equal(count, 1);
});

test('POST /api/auth/login returns a token and the public user', async () => {
  const email = testEmail();
  const password = 'password123';
  await request(app).post('/api/auth/signup').send({
    email,
    password,
    name: 'Login Fan',
  });

  const res = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['token', 'user']);
  assert.equal(res.body.user.email, email);
  assert.equal(res.body.user.role, 'fan');
  assert.equal(JSON.stringify(res.body).includes(password), false);
  assert.equal(Object.hasOwn(res.body.user, 'passwordHash'), false);

  const me = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${res.body.token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, res.body.user.id);
  assert.equal(me.body.user.role, 'fan');
});

test('POST /api/auth/login rejects invalid credentials without revealing which field was wrong', async () => {
  const email = testEmail();
  await request(app).post('/api/auth/signup').send({
    email,
    password: 'password123',
    name: 'Secret Fan',
  });

  const wrongPassword = await request(app).post('/api/auth/login').send({
    email,
    password: 'wrong-password',
  });
  const unknownEmail = await request(app).post('/api/auth/login').send({
    email: testEmail(),
    password: 'password123',
  });

  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.deepEqual(wrongPassword.body, { error: 'Invalid email or password' });
  assert.deepEqual(unknownEmail.body, wrongPassword.body);
});

test('protected routes reject a missing token', async () => {
  const missing = await request(app).get('/api/auth/me');
  assert.equal(missing.status, 401);
  assert.deepEqual(missing.body, { error: 'Authentication required' });

  const adminMissing = await request(app).get('/api/admin/session');
  assert.equal(adminMissing.status, 401);
  assert.deepEqual(adminMissing.body, { error: 'Authentication required' });
});

test('protected routes reject an invalid token', async () => {
  const res = await request(app)
    .get('/api/auth/me')
    .set('Authorization', 'Bearer not-a-real-token');
  assert.equal(res.status, 401);
  assert.deepEqual(res.body, { error: 'Invalid or expired token' });
});

test('a fan token cannot access an admin route, even if the token claims role admin', async () => {
  const email = testEmail();
  const signup = await request(app).post('/api/auth/signup').send({
    email,
    password: 'password123',
    name: 'Ordinary Fan',
  });
  assert.equal(signup.status, 201);

  const asFan = await request(app)
    .get('/api/admin/session')
    .set('Authorization', `Bearer ${signup.body.token}`);
  assert.equal(asFan.status, 403);
  assert.deepEqual(asFan.body, { error: 'Admin access required' });

  const forged = jwt.sign(
    { sub: signup.body.user.id, role: 'admin' },
    env.JWT_SECRET,
    { expiresIn: '1h', algorithm: 'HS256' },
  );
  const forgedRes = await request(app)
    .get('/api/admin/session')
    .set('Authorization', `Bearer ${forged}`);
  assert.equal(forgedRes.status, 403);
  assert.equal(forgedRes.body.user, undefined);
});

test('an admin created in the database can log in and open the admin route', async () => {
  const email = testEmail();
  const password = 'admin-password';
  await prisma.user.create({
    data: {
      email,
      name: 'Seeded Admin',
      passwordHash: await hashPassword(password),
      role: 'admin',
    },
  });

  const login = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');

  const session = await request(app)
    .get('/api/admin/session')
    .set('Authorization', `Bearer ${login.body.token}`);
  assert.equal(session.status, 200);
  assert.equal(session.body.user.email, email);
  assert.equal(session.body.user.role, 'admin');
});

test('signup and login return 400 for invalid input', async () => {
  const signup = await request(app).post('/api/auth/signup').send({
    email: 'not-an-email',
    password: 'short',
    name: '   ',
  });
  assert.equal(signup.status, 400);
  assert.equal(signup.body.error, 'Validation failed');
  assert.ok(signup.body.details.length >= 3);

  const login = await request(app).post('/api/auth/login').send({});
  assert.equal(login.status, 400);
  assert.equal(login.body.error, 'Validation failed');
});
