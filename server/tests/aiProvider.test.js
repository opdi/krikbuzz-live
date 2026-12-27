import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CLOUDFLARE_MODEL,
  createAiProvider,
  createCloudflareProvider,
  createGeminiProvider,
  getAiProviderName,
  getCloudflareModel,
} from '../src/services/aiProvider.js';
import { createGeminiModerator } from '../src/services/moderationService.js';
import { createCommentaryService } from '../src/services/commentaryService.js';
import { createAskService } from '../src/services/askService.js';

test('AI provider selection defaults to gemini and honors AI_PROVIDER=cloudflare', () => {
  assert.equal(getAiProviderName({}), 'gemini');
  assert.equal(getAiProviderName({ AI_PROVIDER: 'gemini' }), 'gemini');
  assert.equal(getAiProviderName({ AI_PROVIDER: 'cloudflare' }), 'cloudflare');
  assert.equal(getCloudflareModel({}), DEFAULT_CLOUDFLARE_MODEL);
  assert.equal(DEFAULT_CLOUDFLARE_MODEL, '@cf/google/gemma-4-26b-a4b-it');
  assert.equal(getCloudflareModel({ CLOUDFLARE_MODEL: '@cf/qwen/qwen3.8-27b' }), '@cf/qwen/qwen3.8-27b');

  const defaultProvider = createAiProvider({ env: { GEMINI_API_KEY: 'g-key' } });
  assert.equal(defaultProvider.name, 'gemini');
  assert.equal(defaultProvider.isConfigured(), true);

  const cfProvider = createAiProvider({
    env: {
      AI_PROVIDER: 'cloudflare',
      CLOUDFLARE_ACCOUNT_ID: 'acc-123',
      CLOUDFLARE_API_TOKEN: 'cf-tok',
    },
  });
  assert.equal(cfProvider.name, 'cloudflare');
  assert.equal(cfProvider.isConfigured(), true);
});

test('Cloudflare provider sends Bearer token, accountId, model, enable_thinking=false, and handles errors', async () => {
  let capturedUrl = null;
  let capturedHeaders = null;
  let capturedBody = null;
  const cf = createCloudflareProvider({
    accountId: 'acc+1/2',
    apiToken: 'cf-secret-token',
    fetchFn: async (url, opts) => {
      capturedUrl = url;
      capturedHeaders = opts.headers;
      capturedBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          result: { response: '{"allowed":true}' },
        }),
      };
    },
  });

  const okRes = await cf.generateText({ prompt: 'test', temperature: 0, maxOutputTokens: 50 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.text, '{"allowed":true}');
  assert.equal(capturedUrl, 'https://api.cloudflare.com/client/v4/accounts/acc%2B1%2F2/ai/run/@cf/google/gemma-4-26b-a4b-it');
  assert.equal(capturedHeaders.Authorization, 'Bearer cf-secret-token');
  assert.deepEqual(capturedBody.chat_template_kwargs, { enable_thinking: false });

  // Missing credentials
  const unconfigured = createCloudflareProvider({});
  assert.equal(unconfigured.isConfigured(), false);
  const missingRes = await unconfigured.generateText({ prompt: 'test' });
  assert.equal(missingRes.ok, false);

  // HTTP error
  const errCf = createCloudflareProvider({
    accountId: 'acc',
    apiToken: 'tok',
    fetchFn: async () => ({
      ok: false,
      status: 429,
      text: async () => JSON.stringify({ errors: [{ code: 10000, message: 'Rate limit exceeded' }] }),
    }),
  });
  const errRes = await errCf.generateText({ prompt: 'test' });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.status, 429);
  assert.equal(errRes.diag.message, 'Rate limit exceeded');
});

test('Moderation, commentary, and Ask services work with Cloudflare provider and fail closed on error/timeout', async () => {
  // 1. Moderation fail-closed when Cloudflare credentials are missing
  const unconfiguredMod = createGeminiModerator({ aiProvider: createCloudflareProvider({}) });
  const unconfResult = await unconfiguredMod('hello');
  assert.equal(unconfResult.allowed, false);
  assert.equal(unconfResult.unavailable, true);

  // 2. Moderation timeout fails closed
  const timeoutMod = createGeminiModerator({
    timeoutMs: 20,
    aiProvider: createCloudflareProvider({
      accountId: 'acc',
      apiToken: 'tok',
      fetchFn: (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
    }),
  });
  const timeoutResult = await timeoutMod('hello');
  assert.equal(timeoutResult.allowed, false);
  assert.equal(timeoutResult.unavailable, true);
  assert.equal(timeoutResult.reason, 'Moderation timed out');

  // 3. Commentary via Cloudflare provider
  let broadcastPayload = null;
  const commService = createCommentaryService({
    prisma: { ball: { updateMany: async () => ({ count: 1 }) } },
    aiProvider: createCloudflareProvider({
      accountId: 'acc',
      apiToken: 'tok',
      fetchFn: async () => ({
        ok: true,
        json: async () => ({ result: { response: 'V. Kohli drives cleanly for four runs.' } }),
      }),
    }),
    onCommentary: (_matchId, payload) => { broadcastPayload = payload; },
  });
  const commText = await commService.enqueueCommentary('demo', {
    seq: 1, innings: 1, over: 1, ballInOver: 1, batsman: 'V. Kohli', bowler: 'M. Starc',
    batterRuns: 4, extras: 0, extraType: 'NONE', totalRuns: 4, isWicket: false, wicketType: null, isLegal: true,
  });
  assert.equal(commText, 'V. Kohli drives cleanly for four runs.');
  assert.deepEqual(broadcastPayload, { ballSeq: 1, text: 'V. Kohli drives cleanly for four runs.' });

  // 4. Ask the Match deterministic + open-ended via Cloudflare provider
  const mockPrisma = {
    match: { findUnique: async () => ({ id: 'demo', teamA: 'India', teamB: 'Australia', currentInnings: 1 }) },
    ball: {
      findMany: async () => [{
        seq: 1, innings: 1, over: 1, ballInOver: 1, batsman: 'V. Kohli', bowler: 'M. Starc',
        batterRuns: 4, extras: 0, extraType: 'NONE', totalRuns: 4, isLegal: true, isWicket: false, wicketType: null,
      }],
    },
  };
  let cfCalled = false;
  const askService = createAskService({
    prisma: mockPrisma,
    aiProvider: createCloudflareProvider({
      accountId: 'acc',
      apiToken: 'tok',
      fetchFn: async () => {
        cfCalled = true;
        return {
          ok: true,
          json: async () => ({ result: { response: 'India are 4/0 in 0.1 overs.' } }),
        };
      },
    }),
  });

  const detRes = await askService.askMatch('demo', 'What is the current score?');
  assert.match(detRes.answer, /Innings 1 score is 4\/0/);
  assert.equal(cfCalled, false);

  const llmRes = await askService.askMatch('demo', 'Summarize the match situation.');
  assert.equal(llmRes.answer, 'India are 4/0 in 0.1 overs.');
  assert.equal(cfCalled, true);
});
