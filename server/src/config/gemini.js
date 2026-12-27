export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function getGeminiModel(rawEnv = process.env) {
  const configured = rawEnv?.GEMINI_MODEL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  return DEFAULT_GEMINI_MODEL;
}
