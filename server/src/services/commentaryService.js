const GEMINI_MODEL = 'gemini-2.0-flash';
const MAX_TRACKED_KEYS = 5000;

/**
 * Asynchronous, non-blocking AI commentary generator for persisted balls.
 * Never throws or blocks the ball persistence / WebSocket broadcast pipeline.
 */
export function createCommentaryService({
  prisma,
  apiKey,
  timeoutMs = 5000,
  fetchFn = fetch,
  onCommentary,
} = {}) {
  const processedKeys = new Set();

  function trackKey(key) {
    if (processedKeys.size >= MAX_TRACKED_KEYS) {
      const first = processedKeys.values().next().value;
      processedKeys.delete(first);
    }
    processedKeys.add(key);
  }

  async function generateCommentaryText(ball) {
    if (!apiKey) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const deliveryData = {
        innings: ball.innings,
        over: ball.over,
        ball: ball.ball ?? ball.ballInOver,
        batsman: ball.batsman,
        bowler: ball.bowler,
        batterRuns: ball.batterRuns,
        extras: ball.extras,
        extraType: ball.extraType,
        totalRuns: ball.totalRuns,
        isWicket: ball.isWicket,
        wicketType: ball.wicketType,
        isLegal: ball.isLegal,
      };

      const prompt = [
        'You are a live cricket commentator.',
        'Write exactly ONE concise, exciting commentary sentence (maximum 25 words) based EXCLUSIVELY on the delivery JSON below.',
        'Never invent player names, scores, wickets, statistics, or events not present in the JSON.',
        'Return ONLY the commentary sentence as plain text, with no quotes or markdown.',
        `Delivery: ${JSON.stringify(deliveryData)}`,
      ].join('\n');

      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 80 },
        }),
        signal: controller.signal,
      });

      if (!res.ok) return null;

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return validateCommentaryText(rawText, ball);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function validateCommentaryText(rawText, ball = {}) {
    if (typeof rawText !== 'string') return null;
    const trimmed = rawText.trim();
    if (!trimmed) return null;
    if (/[\r\n]/.test(trimmed)) return null;

    const normalized = trimmed.replace(/\s+/g, ' ');
    if (normalized.length > 280) return null;

    const words = normalized.split(' ');
    if (words.length > 25) return null;

    // Mask periods only inside the delivery's known player names containing initials (e.g. "V. Kohli", "M. Starc")
    let withoutInitials = normalized;
    for (const name of [ball?.batsman, ball?.bowler]) {
      if (typeof name !== 'string' || !name.includes('.')) continue;
      const normalizedName = name.trim().replace(/\s+/g, ' ');
      if (/^[A-Z]\.\s+[A-Z][a-z]+(?:[-'][A-Z][a-z]+)*$/.test(normalizedName)) {
        const escaped = normalizedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const maskedName = normalizedName.replace(/\./g, '');
        withoutInitials = withoutInitials.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|[.,!?]|$)`, 'g'), `$1${maskedName}`);
      }
    }

    const sentences = withoutInitials
      .split(/[.!?]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length !== 1) return null;

    return normalized;
  }

  /**
   * Fire-and-forget entry point called after a ball is persisted and broadcast.
   */
  function enqueueCommentary(matchId, ball) {
    const key = `${matchId}:${ball.seq}`;
    if (processedKeys.has(key) || ball.commentary) {
      return Promise.resolve(null);
    }
    trackKey(key);

    return (async () => {
      try {
        const text = await generateCommentaryText(ball);
        if (!text) return null;

        const updated = await prisma.ball.updateMany({
          where: { matchId, seq: ball.seq, commentary: null },
          data: { commentary: text },
        });

        if (updated.count === 1 && onCommentary) {
          onCommentary(matchId, { ballSeq: ball.seq, text });
        }
        return updated.count === 1 ? text : null;
      } catch {
        return null;
      }
    })();
  }

  return {
    enqueueCommentary,
  };
}
