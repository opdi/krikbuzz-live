import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { DEFAULT_GEMINI_MODEL, getGeminiModel } from '../src/config/gemini.js';
import { createGeminiModerator } from '../src/services/moderationService.js';
import { createCommentaryService } from '../src/services/commentaryService.js';
import { createAskService } from '../src/services/askService.js';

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

test('getGeminiModel defaults to gemini-3.5-flash-lite and honors GEMINI_MODEL', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(getGeminiModel({}), 'gemini-3.5-flash-lite');
  assert.equal(getGeminiModel({ GEMINI_MODEL: '  ' }), 'gemini-3.5-flash-lite');
  assert.equal(getGeminiModel({ GEMINI_MODEL: 'gemini-3.5-flash-lite' }), 'gemini-3.5-flash-lite');
  assert.equal(getGeminiModel({ GEMINI_MODEL: 'gemini-custom' }), 'gemini-custom');
});

test('moderationService uses injected model and URL-encodes apiKey in Gemini URL', async () => {
  let capturedUrl = null;
  const moderate = createGeminiModerator({
    apiKey: 'test+key/1=2',
    model: 'gemini-injected-mod',
    fetchFn: async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"allowed":true}' }] } }],
        }),
      };
    },
  });

  const result = await moderate('Great shot!');
  assert.equal(result.allowed, true);
  assert.equal(
    capturedUrl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-injected-mod:generateContent?key=test%2Bkey%2F1%3D2'
  );
});

test('commentaryService uses injected model and URL-encodes apiKey in Gemini URL', async () => {
  let capturedUrl = null;
  const mockPrisma = {
    ball: {
      updateMany: async () => ({ count: 1 }),
    },
  };
  const service = createCommentaryService({
    prisma: mockPrisma,
    apiKey: 'test+key/1=2',
    model: 'gemini-injected-comm',
    fetchFn: async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Crisp drive through the covers for four.' }] } }],
        }),
      };
    },
  });

  const text = await service.enqueueCommentary('demo', {
    seq: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    batsman: 'V. Kohli',
    bowler: 'M. Starc',
    batterRuns: 4,
    extras: 0,
    extraType: 'NONE',
    totalRuns: 4,
    isWicket: false,
    wicketType: null,
    isLegal: true,
  });

  assert.equal(text, 'Crisp drive through the covers for four.');
  assert.equal(
    capturedUrl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-injected-comm:generateContent?key=test%2Bkey%2F1%3D2'
  );
});

test('askService uses injected model and URL-encodes apiKey in Gemini URL', async () => {
  let capturedUrl = null;
  const mockPrisma = {
    match: {
      findUnique: async () => ({
        id: 'demo',
        teamA: 'India',
        teamB: 'Australia',
        status: 'LIVE',
      }),
    },
    ball: {
      findMany: async () => [
        {
          seq: 1,
          innings: 1,
          over: 1,
          ballInOver: 1,
          batsman: 'V. Kohli',
          bowler: 'M. Starc',
          batterRuns: 4,
          extras: 0,
          extraType: 'NONE',
          totalRuns: 4,
          isLegal: true,
          isWicket: false,
          wicketType: null,
        },
      ],
    },
  };
  const service = createAskService({
    prisma: mockPrisma,
    apiKey: 'test+key/1=2',
    model: 'gemini-injected-ask',
    fetchFn: async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'India are 4 for 0.' }] } }],
        }),
      };
    },
  });

  const result = await service.askMatch('demo', 'Summarize the match situation so far.');
  assert.equal(result.answer, 'India are 4 for 0.');
  assert.equal(
    capturedUrl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-injected-ask:generateContent?key=test%2Bkey%2F1%3D2'
  );
});

test('moderationService logs sanitized 429 diagnostic details and fails closed', async () => {
  const logged = [];
  const origError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const moderate = createGeminiModerator({
      apiKey: 'secret-key-should-not-log',
      model: 'gemini-3.5-flash-lite',
      fetchFn: async () => ({
        ok: false,
        status: 429,
        text: async () =>
          JSON.stringify({
            error: {
              code: 429,
              message: 'Quota exceeded for quota metric.',
              status: 'RESOURCE_EXHAUSTED',
              details: [
                {
                  '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
                  violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }],
                },
                {
                  '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                  retryDelay: '42s',
                },
              ],
            },
          }),
      }),
    });

    const result = await moderate('sensitive-user-message');
    assert.deepEqual(result, {
      allowed: false,
      unavailable: true,
      reason: 'Moderation API error (429)',
    });
    assert.equal(logged.length, 1);
    assert.match(logged[0], /RESOURCE_EXHAUSTED/);
    assert.match(logged[0], /GenerateRequestsPerMinutePerProjectPerModel-FreeTier/);
    assert.match(logged[0], /42s/);
    assert.doesNotMatch(logged[0], /secret-key-should-not-log/);
    assert.doesNotMatch(logged[0], /sensitive-user-message/);
  } finally {
    console.error = origError;
  }
});
