/**
 * In-memory sliding-window rate limiter for single-instance deployment.
 * Synchronous check+record avoids race conditions across concurrent requests.
 */
export function createSlidingWindowLimiter({ maxRequests = 5, windowMs = 10_000, nowFn = Date.now } = {}) {
  const buckets = new Map();

  function consume(key) {
    const now = nowFn();
    const cutoff = now - windowMs;
    const timestamps = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(1, oldest + windowMs - now);
      buckets.set(key, timestamps);
      return { allowed: false, retryAfterMs };
    }

    timestamps.push(now);
    buckets.set(key, timestamps);
    return { allowed: true };
  }

  function reset() {
    buckets.clear();
  }

  return { consume, reset };
}
