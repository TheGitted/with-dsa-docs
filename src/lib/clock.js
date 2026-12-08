import { DomainError } from '../domain/errors.js';

export function createClock(nowProvider = () => Date.now()) {
  if (typeof nowProvider !== 'function') {
    throw new DomainError('VALIDATION', 'Clock provider must be a function');
  }

  return Object.freeze({
    now() {
      const currentTime = nowProvider();

      if (!Number.isSafeInteger(currentTime)) {
        throw new DomainError('VALIDATION', 'Clock must provide a safe integer timestamp');
      }

      return currentTime;
    }
  });
}

export const systemClock = createClock();
