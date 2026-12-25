/**
 * In-memory sliding-window rate limiter for single-instance deployment.
 * Synchronous check+record avoids race conditions across concurrent requests.
 */
export function createSlidingWindowLimiter({ maxRequests = 5, windowMs = 10_000, nowFn = Date.now } = {}) {
  const buckets = new Map();

  function pruneExpired(cutoff) {
    for (const [key, timestamps] of buckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        buckets.delete(key);
      } else if (active.length !== timestamps.length) {
        buckets.set(key, active);
      }
    }
  }

  function consume(key) {
    const now = nowFn();
    const cutoff = now - windowMs;
    pruneExpired(cutoff);

    const timestamps = buckets.get(key) ?? [];
    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(1, oldest + windowMs - now);
      return { allowed: false, retryAfterMs };
    }

    timestamps.push(now);
    buckets.set(key, timestamps);
    return { allowed: true };
  }

  function size() {
    return buckets.size;
  }

  function reset() {
    buckets.clear();
  }

  return { consume, size, reset };
}
