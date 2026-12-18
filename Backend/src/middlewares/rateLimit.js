import { ApiError } from '../utils/errors.js';

/**
 * Fixed-window in-memory rate limiter keyed by IP (+ optional extra key).
 * Enough for a single-process CRM server; resets automatically after the window.
 */
export function createRateLimiter({ windowMs, max, message, keyPrefix = 'rl', keyFn }) {
  const hits = new Map();

  // Drop stale entries now and then so the map cannot grow forever.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  sweep.unref?.();

  return function rateLimit(req, res, next) {
    const key = `${keyPrefix}:${keyFn ? keyFn(req) : (req.ip || req.socket?.remoteAddress || 'unknown')}`;
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((entry.resetAt - now) / 1000)));
    if (entry.count > max) {
      const waitMin = Math.max(1, Math.ceil((entry.resetAt - now) / 60000));
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return next(new ApiError(429, message || `Too many attempts. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.`));
    }
    return next();
  };
}

/**
 * Count failed logins per IP + staff id and block once over the limit. Successful
 * logins clear the counter for that key.
 */
export function createLoginThrottle({ windowMs, max }) {
  const failures = new Map();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of failures) {
      if (entry.resetAt <= now) failures.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  sweep.unref?.();

  return {
    /** Throws 429 when this IP+staff pair is currently locked out. */
    check(key) {
      const entry = failures.get(key);
      if (entry && entry.resetAt > Date.now() && entry.count >= max) {
        const waitMin = Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 60000));
        throw new ApiError(429, `Too many wrong passwords. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.`);
      }
    },
    fail(key) {
      const now = Date.now();
      const entry = failures.get(key);
      if (!entry || entry.resetAt <= now) {
        failures.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        entry.count += 1;
      }
    },
    succeed(key) {
      failures.delete(key);
    },
  };
}
