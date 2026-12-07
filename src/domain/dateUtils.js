import { DomainError } from './errors.js';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

export function parseIsoDate(value, label = 'Date') {
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION', `${label} must be an ISO date string`);
  }

  const match = ISO_DATE_PATTERN.exec(value);

  if (!match) {
    throw new DomainError('VALIDATION', `${label} must be an ISO date string`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] === undefined ? 0 : Number(match[4]);
  const minute = match[5] === undefined ? 0 : Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ][month - 1];

  if (
    month < 1
    || month > 12
    || day < 1
    || day > daysInMonth
    || hour > 23
    || minute > 59
    || second > 59
  ) {
    throw new DomainError('VALIDATION', `${label} must be a real ISO date`);
  }

  const timeZone = match[8];

  if (timeZone && timeZone !== 'Z') {
    const offsetHour = Number(timeZone.slice(1, 3));
    const offsetMinute = Number(timeZone.slice(4, 6));

    if (offsetHour > 23 || offsetMinute > 59) {
      throw new DomainError('VALIDATION', `${label} must have a valid time-zone offset`);
    }
  }

  const dateTime = value.includes('T') && !timeZone ? `${value}Z` : value;
  const timestamp = Date.parse(dateTime);

  if (!Number.isFinite(timestamp)) {
    throw new DomainError('VALIDATION', `${label} must be a real ISO date`);
  }

  return timestamp;
}

export function isDateOnly(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
