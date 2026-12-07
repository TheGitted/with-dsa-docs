import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);
const TOKEN_LIFETIME_SECONDS = 60 * 60;
const MAX_TOKEN_LENGTH = 8192;

function unauthenticated() {
  return new DomainError('UNAUTHENTICATED', 'A valid, unexpired bearer token is required');
}

export function getTokenSecret() {
  const secret = process.env.JWT_SECRET;

  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_SECRET must be set to a secret of at least 32 bytes');
  }

  return secret;
}

function secretBuffer(secret) {
  const selectedSecret = secret ?? getTokenSecret();

  if (typeof selectedSecret !== 'string' || Buffer.byteLength(selectedSecret) < 32) {
    throw new Error('JWT_SECRET must be at least 32 bytes');
  }

  return Buffer.from(selectedSecret, 'utf8');
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeJson(segment) {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    throw unauthenticated();
  }
}

export function signToken(user, options = {}) {
  if (user === null || typeof user !== 'object' || Array.isArray(user)) {
    throw new TypeError('Token user claims must be an object');
  }

  const subject = user.sub ?? user.id;
  const { email, role } = user;
  const expiresInSeconds = options.expiresInSeconds ?? TOKEN_LIFETIME_SECONDS;
  const now = options.now ?? Math.floor(Date.now() / 1000);

  if (
    typeof subject !== 'string'
    || subject.length === 0
    || typeof email !== 'string'
    || !ROLES.has(role)
    || !Number.isSafeInteger(expiresInSeconds)
    || expiresInSeconds < 1
    || !Number.isSafeInteger(now)
    || !Number.isSafeInteger(now + expiresInSeconds)
  ) {
    throw new TypeError('Token claims or expiry are invalid');
  }

  const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const payload = encodeJson({
    sub: subject,
    email,
    role,
    iat: now,
    exp: now + expiresInSeconds
  });
  const signingInput = `${header}.${payload}`;
  const signature = createHmac('sha256', secretBuffer(options.secret))
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifyToken(token, options = {}) {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) {
    throw unauthenticated();
  }

  const segments = token.split('.');

  if (
    segments.length !== 3
    || segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))
  ) {
    throw unauthenticated();
  }

  const header = decodeJson(segments[0]);

  if (header === null || typeof header !== 'object' || header.alg !== 'HS256') {
    throw unauthenticated();
  }

  const expectedSignature = createHmac('sha256', secretBuffer(options.secret))
    .update(`${segments[0]}.${segments[1]}`)
    .digest();
  const actualSignature = Buffer.from(segments[2], 'base64url');

  if (
    actualSignature.length !== expectedSignature.length
    || !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw unauthenticated();
  }

  const payload = decodeJson(segments[1]);
  const now = options.now ?? Math.floor(Date.now() / 1000);

  if (
    payload === null
    || typeof payload !== 'object'
    || typeof payload.sub !== 'string'
    || payload.sub.length === 0
    || typeof payload.email !== 'string'
    || !ROLES.has(payload.role)
    || !Number.isSafeInteger(payload.exp)
    || payload.exp <= now
  ) {
    throw unauthenticated();
  }

  return payload;
}
