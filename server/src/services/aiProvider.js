import { getGeminiModel } from '../config/gemini.js';

export const DEFAULT_CLOUDFLARE_MODEL = '@cf/google/gemma-4-26b-a4b-it';

export function getCloudflareModel(rawEnv = process.env) {
  const configured = rawEnv?.CLOUDFLARE_MODEL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  return DEFAULT_CLOUDFLARE_MODEL;
}

export function getAiProviderName(rawEnv = process.env) {
  const configured = rawEnv?.AI_PROVIDER;
  if (typeof configured === 'string' && configured.trim().toLowerCase() === 'cloudflare') {
    return 'cloudflare';
  }
  return 'gemini';
}

/**
 * Google Gemini provider adapter.
 * Returns { ok, status, text, diag } without throwing on HTTP errors.
 */
export function createGeminiProvider({
  apiKey,
  model = getGeminiModel(),
  fetchFn = fetch,
} = {}) {
  return {
    name: 'gemini',
    isConfigured() {
      return Boolean(apiKey);
    },
    async generateText({ prompt, temperature = 0, maxOutputTokens, responseMimeType, signal } = {}) {
      if (!apiKey) {
        return { ok: false, status: 0, text: null, diag: { error: 'Gemini API key not configured' } };
      }

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = { temperature };
      if (maxOutputTokens !== undefined) generationConfig.maxOutputTokens = maxOutputTokens;
      if (responseMimeType) generationConfig.responseMimeType = responseMimeType;

      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig,
        }),
        signal,
      });

      if (!res.ok) {
        let diag = { httpStatus: res.status };
        try {
          const errText = await res.text();
          const errJson = JSON.parse(errText);
          const gErr = errJson?.error;
          const details = Array.isArray(gErr?.details) ? gErr.details : [];
          const quotaDetail = details.find((d) => Array.isArray(d?.violations) && d.violations.length > 0);
          const retryDetail = details.find((d) => typeof d?.retryDelay === 'string');
          diag = {
            httpStatus: res.status,
            errorStatus: gErr?.status ?? null,
            message: typeof gErr?.message === 'string' ? gErr.message.slice(0, 300) : null,
            quotaMetric: quotaDetail?.violations?.[0]?.quotaMetric ?? null,
            quotaLimit: quotaDetail?.violations?.[0]?.quotaId ?? null,
            retryDelay: retryDetail?.retryDelay ?? null,
          };
        } catch {
          // Ignore body parse errors
        }
        return { ok: false, status: res.status, text: null, diag };
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
      return { ok: true, status: res.status, text, diag: null };
    },
  };
}

/**
 * Cloudflare Workers AI provider adapter (e.g. @cf/qwen/qwen3.8-27b).
 * Returns { ok, status, text, diag } without throwing on HTTP errors.
 */
export function createCloudflareProvider({
  accountId,
  apiToken,
  model = getCloudflareModel(),
  fetchFn = fetch,
} = {}) {
  return {
    name: 'cloudflare',
    isConfigured() {
      return Boolean(accountId && apiToken);
    },
    async generateText({ prompt, temperature = 0, maxOutputTokens, signal } = {}) {
      if (!accountId || !apiToken) {
        return { ok: false, status: 0, text: null, diag: { error: 'Cloudflare credentials not configured' } };
      }

      const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;
      const payload = {
        messages: [{ role: 'user', content: prompt }],
        temperature,
        chat_template_kwargs: { enable_thinking: false },
      };
      if (maxOutputTokens !== undefined) {
        payload.max_tokens = maxOutputTokens;
      }

      const res = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify(payload),
        signal,
      });

      if (!res.ok) {
        let diag = { httpStatus: res.status };
        try {
          const errText = await res.text();
          const errJson = JSON.parse(errText);
          const firstErr = Array.isArray(errJson?.errors) ? errJson.errors[0] : null;
          diag = {
            httpStatus: res.status,
            code: firstErr?.code ?? null,
            message: typeof firstErr?.message === 'string' ? firstErr.message.slice(0, 300) : null,
          };
        } catch {
          // Ignore body parse errors
        }
        return { ok: false, status: res.status, text: null, diag };
      }

      const data = await res.json();
      const text =
        data?.result?.response ??
        data?.result?.choices?.[0]?.message?.content ??
        null;
      return { ok: true, status: res.status, text, diag: null };
    },
  };
}

/**
 * Factory selecting the configured AI provider ('gemini' by default, or 'cloudflare').
 */
export function createAiProvider({ provider, env = process.env, fetchFn = fetch } = {}) {
  const selected = provider ?? getAiProviderName(env);
  if (selected === 'cloudflare') {
    return createCloudflareProvider({
      accountId: env?.CLOUDFLARE_ACCOUNT_ID,
      apiToken: env?.CLOUDFLARE_API_TOKEN,
      model: getCloudflareModel(env),
      fetchFn,
    });
  }
  return createGeminiProvider({
    apiKey: env?.GEMINI_API_KEY,
    model: getGeminiModel(env),
    fetchFn,
  });
}
