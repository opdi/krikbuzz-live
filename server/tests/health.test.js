import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

test('GET /api/health returns exact {"status":"ok"}', async () => {
  const app = createApp();
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('loadEnv validates required environment variables', () => {
  assert.throws(() => loadEnv({}), /Invalid environment configuration/);

  const valid = loadEnv({
    PORT: '4000',
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/krikbuzz',
    JWT_SECRET: 'super-secret-jwt-key',
  });
  assert.equal(valid.PORT, 4000);
  assert.equal(valid.NODE_ENV, 'test');
});
