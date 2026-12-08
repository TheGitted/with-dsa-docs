import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import { createClock } from '../src/lib/clock.js';
import { mockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import {
  assertTicketSigningSecret,
  signTicketToken,
  verifyTicketToken
} from '../src/lib/ticketToken.js';
import {
  clientIpAddress,
  createRateLimiter
} from '../src/lib/rateLimit.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';
import { startServer } from '../src/server.js';
import {
  addTicketTier,
  createEvent,
  publishEvent
} from '../src/services/eventService.js';
import {
  cancelBooking,
  createBooking,
  listBookingsForUser,
  payForBooking
} from '../src/services/bookingService.js';
import { checkInBooking } from '../src/services/checkinService.js';
import { encodeQrMatrix } from '../public/js/qr.js';

const TEST_JWT_SECRET = 'build-nine-login-test-secret-key';
const TEST_TICKET_SECRET = 'build-nine-ticket-test-secret-key';
const DAY_MS = 24 * 60 * 60 * 1000;
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.TICKET_SIGNING_SECRET = TEST_TICKET_SECRET;

function assertCode(operation, code) {
  assert.throws(operation, (error) => error instanceof DomainError && error.code === code);
}

async function assertRejectedCode(operation, code) {
  await assert.rejects(
    operation,
    (error) => error instanceof DomainError && error.code === code
  );
}

async function createPaidBooking(repository, clock, tier, userId) {
  const booking = await createBooking(repository, userId, {
    tierId: tier.id,
    quantity: 1
  }, { clock });
  await payForBooking(repository, mockPaymentGateway, userId, booking.reference, { clock });
  return booking;
}

async function createEventAndTier(repository, clock, capacity = 2) {
  const event = await createEvent(repository, 'organizer', {
    title: 'Build 9 Check-in',
    city: 'Lagos',
    venue: 'Test Hall',
    date: new Date(clock.now() + 30 * DAY_MS).toISOString()
  });
  const tier = await addTicketTier(repository, 'organizer', event.id, {
    name: 'General',
    capacity,
    priceCents: 5000
  });
  await publishEvent(repository, 'organizer', event.id);
  return { event, tier };
}

function bearerToken(userId, role) {
  return signToken({
    id: userId,
    email: `${userId}@example.test`,
    role
  }, { secret: TEST_JWT_SECRET });
}

async function sendCheckin(baseUrl, token, body) {
  const response = await fetch(`${baseUrl}/api/checkin`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  return { response, payload: await response.json() };
}

test('ticket token signs only the reference and issue time and rejects edited codes', () => {
  const token = signTicketToken('ABCD-EFGH', {
    secret: TEST_TICKET_SECRET,
    issuedAt: 200
  });
  const [encodedPayload, encodedSignature] = token.split('.');
  const rawPayload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));

  assert.deepEqual(rawPayload, { r: 'ABCD-EFGH', iat: 200 });
  assert.deepEqual(verifyTicketToken(token, {
    secret: TEST_TICKET_SECRET,
    now: 200
  }), { reference: 'ABCD-EFGH', issuedAt: 200 });

  const changedSignature = `${encodedPayload}.${encodedSignature[0] === 'A' ? 'B' : 'A'}${encodedSignature.slice(1)}`;
  assertCode(() => verifyTicketToken(changedSignature, {
    secret: TEST_TICKET_SECRET,
    now: 200
  }), 'INVALID');
  assertCode(() => verifyTicketToken(token, {
    secret: TEST_TICKET_SECRET,
    now: 199
  }), 'INVALID');
  const originalTicketSecret = process.env.TICKET_SIGNING_SECRET;

  try {
    process.env.TICKET_SIGNING_SECRET = TEST_JWT_SECRET;
    assert.throws(assertTicketSigningSecret, /must differ from JWT_SECRET/);
  } finally {
    process.env.TICKET_SIGNING_SECRET = originalTicketSecret;
  }
});

test('local QR generator returns a fixed QR matrix and rejects oversized input', () => {
  const ticketCode = signTicketToken('ABCD-EFGH', {
    secret: TEST_TICKET_SECRET,
    issuedAt: 200
  });
  const matrix = encodeQrMatrix(ticketCode);

  assert.equal(matrix.length, 37);
  assert.equal(matrix.every((row) => row.length === 37), true);
  assert.equal(matrix[0][0], true);
  assert.equal(matrix[3][3], true);
  assert.equal(matrix[3][1], false);
  assert.throws(() => encodeQrMatrix('x'.repeat(107)), RangeError);
});

test('check-in rejects forged, cancelled and wrong-event codes', async (t) => {
  let now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  const repository = createSqliteRepository({ path: ':memory:' });
  t.after(() => repository.close());
  const { event, tier } = await createEventAndTier(repository, clock, 3);
  const paid = await createPaidBooking(repository, clock, tier, 'attendee-one');
  const cancelled = await createPaidBooking(repository, clock, tier, 'attendee-two');
  await cancelBooking(repository, mockPaymentGateway, 'attendee-two', cancelled.reference, { clock });
  const unpaid = await createBooking(repository, 'attendee-three', {
    tierId: tier.id,
    quantity: 1
  }, { clock });
  await cancelBooking(repository, mockPaymentGateway, 'attendee-three', unpaid.reference, { clock });

  const validCode = signTicketToken(paid.reference, {
    secret: TEST_TICKET_SECRET,
    issuedAt: Math.floor(now / 1000)
  });
  const cancelledCode = signTicketToken(cancelled.reference, {
    secret: TEST_TICKET_SECRET,
    issuedAt: Math.floor(now / 1000)
  });
  const unpaidCancelledCode = signTicketToken(unpaid.reference, {
    secret: TEST_TICKET_SECRET,
    issuedAt: Math.floor(now / 1000)
  });
  const [encodedPayload, signature] = validCode.split('.');
  const forgedCode = `${encodedPayload[0] === 'A' ? 'B' : 'A'}${encodedPayload.slice(1)}.${signature}`;

  await assertRejectedCode(checkInBooking(repository, {
    code: forgedCode,
    eventId: event.id
  }, { clock }), 'INVALID');
  await assertRejectedCode(checkInBooking(repository, {
    code: cancelledCode,
    eventId: event.id
  }, { clock }), 'INVALID');
  await assertRejectedCode(checkInBooking(repository, {
    code: unpaidCancelledCode,
    eventId: event.id
  }, { clock }), 'INVALID');
  await assertRejectedCode(checkInBooking(repository, {
    code: validCode,
    eventId: 'another-event'
  }, { clock }), 'INVALID');
});

test('staff check-in is atomic, reports duplicates, blocks other roles and sends security headers', async (t) => {
  const now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  const repository = createSqliteRepository({ path: ':memory:' });
  const { event, tier } = await createEventAndTier(repository, clock, 2);
  const paid = await createPaidBooking(repository, clock, tier, 'attendee-three');
  const cancelled = await createPaidBooking(repository, clock, tier, 'attendee-four');
  await cancelBooking(repository, mockPaymentGateway, 'attendee-four', cancelled.reference, { clock });
  const [paidView] = await listBookingsForUser(repository, 'attendee-three', { clock });
  const server = startServer(0, { repository, clock });
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    repository.close();
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const requestBody = { code: paidView.ticketCode, eventId: event.id };

  const wrongRole = await sendCheckin(baseUrl, bearerToken('attendee-three', 'attendee'), requestBody);
  assert.equal(wrongRole.response.status, 403);
  assert.equal(wrongRole.payload.error.code, 'FORBIDDEN');

  const forged = await sendCheckin(
    baseUrl,
    bearerToken('staff-one', 'staff'),
    { code: 'not-a-ticket', eventId: event.id }
  );
  assert.equal(forged.response.status, 400);
  assert.equal(forged.payload.error.code, 'INVALID');

  const wrongEvent = await sendCheckin(
    baseUrl,
    bearerToken('staff-one', 'staff'),
    { ...requestBody, eventId: 'different-event' }
  );
  assert.equal(wrongEvent.response.status, 400);
  assert.equal(wrongEvent.payload.error.code, 'INVALID');

  const attempts = await Promise.all([
    sendCheckin(baseUrl, bearerToken('staff-one', 'staff'), requestBody),
    sendCheckin(baseUrl, bearerToken('staff-two', 'staff'), requestBody)
  ]);
  assert.equal(attempts.filter(({ response }) => response.status === 200).length, 1);
  assert.equal(attempts.filter(({ response }) => response.status === 409).length, 1);
  const duplicate = attempts.find(({ response }) => response.status === 409);
  assert.equal(duplicate.payload.error.code, 'DUPLICATE_SCAN');
  assert.ok(duplicate.payload.error.message.includes(new Date(now).toISOString()));

  const cancelledScan = await sendCheckin(
    baseUrl,
    bearerToken('staff-one', 'staff'),
    {
      code: signTicketToken(cancelled.reference, {
        secret: TEST_TICKET_SECRET,
        issuedAt: Math.floor(now / 1000)
      }),
      eventId: event.id
    }
  );
  assert.equal(cancelledScan.payload.error.code, 'INVALID');

  const page = await fetch(`${baseUrl}/checkin.html`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe-inline/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('rate limiter isolates IPs and resets at the window boundary', () => {
  let now = 1000;
  const clock = createClock(() => now);
  const limit = createRateLimiter({ limit: 2, windowMs: 1000, clock });

  limit('192.0.2.1');
  limit('192.0.2.1');
  assertCode(() => limit('192.0.2.1'), 'RATE_LIMITED');
  limit('192.0.2.2');
  now += 1000;
  limit('192.0.2.1');

  assert.equal(clientIpAddress({
    socket: { remoteAddress: '192.0.2.8' },
    headers: { 'x-forwarded-for': '198.51.100.4' }
  }), '192.0.2.8');
});

test('login and check-in HTTP routes enforce their per-IP limits', async (t) => {
  const now = Date.now();
  const clock = createClock(() => now);
  const repository = createMemoryRepository();
  const server = startServer(0, {
    repository,
    clock,
    loginRateLimiter: createRateLimiter({ limit: 2, windowMs: 60_000, clock }),
    checkinRateLimiter: createRateLimiter({ limit: 1, windowMs: 60_000, clock })
  });
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  for (const expectedStatus of [401, 401, 429]) {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'unknown@example.test', password: 'wrong-password' })
    });
    assert.equal(response.status, expectedStatus);
  }

  const checkinBody = JSON.stringify({ code: 'invalid-code', eventId: 'event-1' });
  const firstScan = await fetch(`${baseUrl}/api/checkin`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${bearerToken('staff-rate-limit', 'staff')}`,
      'content-type': 'application/json'
    },
    body: checkinBody
  });
  const limitedScan = await fetch(`${baseUrl}/api/checkin`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${bearerToken('staff-rate-limit', 'staff')}`,
      'content-type': 'application/json'
    },
    body: checkinBody
  });
  assert.equal(firstScan.status, 400);
  assert.equal(limitedScan.status, 429);
});
