import { DomainError } from '../domain/errors.js';
import { systemClock } from './clock.js';

export const RATE_LIMIT_WINDOW_MS = 60 * 1000;
export const LOGIN_ATTEMPT_LIMIT = 10;
export const CHECKIN_ATTEMPT_LIMIT = 30;

export function clientIpAddress(request) {
  const address = request?.socket?.remoteAddress;
  return typeof address === 'string' && address.length > 0 ? address : 'unknown';
}

export function createRateLimiter({
  limit,
  windowMs = RATE_LIMIT_WINDOW_MS,
  clock = systemClock
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new DomainError('VALIDATION', 'Rate limit must be a positive safe integer');
  }

  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new DomainError('VALIDATION', 'Rate limit window must be a positive safe integer');
  }

  if (!clock || typeof clock.now !== 'function') {
    throw new DomainError('VALIDATION', 'A clock is required for rate limiting');
  }

  const clients = new Map();
  let requestCount = 0;

  return function enforceLimit(key) {
    const clientKey = typeof key === 'string' && key.length > 0 ? key : 'unknown';
    const now = clock.now();
    const current = clients.get(clientKey);

    if (!current || current.resetAt <= now) {
      const resetAt = now + windowMs;

      if (!Number.isSafeInteger(resetAt)) {
        throw new DomainError('VALIDATION', 'Rate limit reset time is outside the safe timestamp range');
      }

      clients.set(clientKey, { count: 1, resetAt });
    } else if (current.count >= limit) {
      const retryAfterSeconds = Math.ceil((current.resetAt - now) / 1000);
      throw new DomainError(
        'RATE_LIMITED',
        `Too many attempts. Try again in ${retryAfterSeconds} second(s).`
      );
    } else {
      current.count += 1;
    }

    requestCount += 1;

    if (requestCount % 100 === 0) {
      for (const [client, entry] of clients) {
        if (entry.resetAt <= now) {
          clients.delete(client);
        }
      }
    }
  };
}
