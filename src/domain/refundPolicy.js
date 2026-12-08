import { DomainError } from './errors.js';
import { parseIsoDate } from './dateUtils.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestampFromNow(now) {
  if (now instanceof Date) {
    const timestamp = now.getTime();

    if (Number.isSafeInteger(timestamp)) {
      return timestamp;
    }
  } else if (typeof now === 'number' && Number.isSafeInteger(now)) {
    return now;
  } else if (typeof now === 'string') {
    return parseIsoDate(now, 'Current time');
  }

  throw new DomainError('VALIDATION', 'Current time must be a valid timestamp or ISO date');
}

export function calculateRefund(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Refund details must be an object');
  }

  const { amountCents, startsAt, now } = input;

  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'Refund amount must be a non-negative whole number of cents');
  }

  const startTime = parseIsoDate(startsAt, 'Event start');
  const currentTime = timestampFromNow(now);
  const timeUntilStart = startTime - currentTime;

  if (timeUntilStart <= 0) {
    throw new DomainError('EVENT_STARTED', 'The event has already started');
  }

  const refundRate = timeUntilStart >= 7 * DAY_MS
    ? 1
    : timeUntilStart >= 2 * DAY_MS
      ? 0.5
      : 0;

  return Math.floor(amountCents * refundRate);
}
