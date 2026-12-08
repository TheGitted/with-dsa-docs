import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const TOKEN_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN_LENGTH = 512;

function resolveSecret(secret = process.env.TICKET_SIGNING_SECRET) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('TICKET_SIGNING_SECRET must be set to a secret of at least 32 bytes');
  }

  if (
    process.env.JWT_SECRET
    && Buffer.from(secret, 'utf8').equals(Buffer.from(process.env.JWT_SECRET, 'utf8'))
  ) {
    throw new Error('TICKET_SIGNING_SECRET must differ from JWT_SECRET');
  }

  return Buffer.from(secret, 'utf8');
}

export function assertTicketSigningSecret() {
  resolveSecret();
}

function assertReference(reference) {
  if (typeof reference !== 'string' || reference.trim().length === 0 || reference.length > 128) {
    throw new DomainError('VALIDATION', 'A valid booking reference is required');
  }
}

function assertIssuedAt(issuedAt) {
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new DomainError('VALIDATION', 'Ticket issue time must be a non-negative integer');
  }
}

function signature(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest();
}

export function signTicketToken(reference, { secret, issuedAt = Math.floor(Date.now() / 1000) } = {}) {
  assertReference(reference);
  assertIssuedAt(issuedAt);
  const payload = Buffer.from(JSON.stringify({ r: reference, iat: issuedAt })).toString('base64url');
  const signed = signature(payload, resolveSecret(secret)).toString('base64url');
  return `${payload}.${signed}`;
}

export function verifyTicketToken(token, { secret, now = Math.floor(Date.now() / 1000) } = {}) {
  if (
    typeof token !== 'string'
    || token.length > MAX_TOKEN_LENGTH
    || !Number.isSafeInteger(now)
    || now < 0
  ) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  const parts = token.split('.');

  if (parts.length !== 2 || parts.some((part) => !TOKEN_SEGMENT_PATTERN.test(part))) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  const [encodedPayload, encodedSignature] = parts;
  const actualSignature = Buffer.from(encodedSignature, 'base64url');
  const expectedSignature = signature(encodedPayload, resolveSecret(secret));

  if (
    actualSignature.length !== expectedSignature.length
    || !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  let payload;

  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  if (
    payload === null
    || typeof payload !== 'object'
    || Array.isArray(payload)
    || Object.keys(payload).length !== 2
    || typeof payload.r !== 'string'
    || payload.r.length === 0
    || payload.r.length > 128
    || !Number.isSafeInteger(payload.iat)
    || payload.iat < 0
    || payload.iat > now
  ) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  return { reference: payload.r, issuedAt: payload.iat };
}
