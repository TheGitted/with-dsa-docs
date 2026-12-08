import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { signToken } from '../src/lib/token.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { startServer } from '../src/server.js';

const TEST_SECRET = 'build-seven-auth-tests-secret-key';
process.env.JWT_SECRET = TEST_SECRET;
process.env.TICKET_SIGNING_SECRET = 'build-nine-auth-tests-secret-key';

async function startTestServer(t, repository = createMemoryRepository()) {
  const server = startServer(0, { repository });
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {};

  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  return { response, payload: await response.json() };
}

async function signup(baseUrl, email, role = 'attendee') {
  return request(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'a-secure-password', role }
  });
}

test('signup, login and current-user response never expose a password', async (t) => {
  const baseUrl = await startTestServer(t);
  const created = await signup(baseUrl, 'Ada@example.test');

  assert.equal(created.response.status, 201);
  assert.equal(created.payload.user.email, 'ada@example.test');
  assert.equal(created.payload.user.role, 'attendee');
  assert.equal(Object.hasOwn(created.payload, 'password'), false);
  assert.equal(Object.hasOwn(created.payload.user, 'passwordHash'), false);

  const duplicate = await signup(baseUrl, 'ADA@example.test');
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.payload.error.code, 'EMAIL_TAKEN');

  const successfulLogin = await request(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'ada@example.test', password: 'a-secure-password' }
  });
  assert.equal(successfulLogin.response.status, 200);
  assert.equal(successfulLogin.payload.user.id, created.payload.user.id);

  const currentUser = await request(baseUrl, '/api/auth/me', {
    token: successfulLogin.payload.token
  });
  assert.equal(currentUser.response.status, 200);
  assert.deepEqual(currentUser.payload, created.payload.user);
  assert.equal(JSON.stringify(currentUser.payload).includes('password'), false);

  const wrongPassword = await request(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'ada@example.test', password: 'wrong-password' }
  });
  const unknownEmail = await request(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'nobody@example.test', password: 'wrong-password' }
  });
  assert.equal(wrongPassword.response.status, 401);
  assert.equal(unknownEmail.response.status, 401);
  assert.deepEqual(wrongPassword.payload.error, unknownEmail.payload.error);
  assert.equal(wrongPassword.payload.error.code, 'INVALID_CREDENTIALS');
});

test('bad and expired bearer tokens are rejected, and route roles are enforced', async (t) => {
  const baseUrl = await startTestServer(t);
  const organizer = await signup(baseUrl, 'org@example.test', 'organizer');
  const attendee = await signup(baseUrl, 'attendee@example.test', 'attendee');

  const badToken = await request(baseUrl, '/api/auth/me', { token: 'not.a.token' });
  assert.equal(badToken.response.status, 401);
  assert.equal(badToken.payload.error.code, 'UNAUTHENTICATED');

  const validToken = signToken({
    id: 'algorithm-test',
    email: 'algorithm@example.test',
    role: 'attendee'
  }, { secret: TEST_SECRET });
  const tokenParts = validToken.split('.');
  tokenParts[0] = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const invalidAlgorithm = await request(baseUrl, '/api/auth/me', {
    token: tokenParts.join('.')
  });
  assert.equal(invalidAlgorithm.response.status, 401);
  assert.equal(invalidAlgorithm.payload.error.code, 'UNAUTHENTICATED');

  const expiredToken = signToken({
    id: 'expired-user',
    email: 'expired@example.test',
    role: 'attendee'
  }, { secret: TEST_SECRET, now: 100, expiresInSeconds: 30 });
  const expired = await request(baseUrl, '/api/auth/me', { token: expiredToken });
  assert.equal(expired.response.status, 401);
  assert.equal(expired.payload.error.code, 'UNAUTHENTICATED');

  const forbiddenCreateEvent = await request(baseUrl, '/api/events', {
    method: 'POST',
    token: attendee.payload.token,
    body: {
      title: 'Forbidden event',
      city: 'Lagos',
      venue: 'Hall',
      date: '2027-01-10'
    }
  });
  assert.equal(forbiddenCreateEvent.response.status, 403);
  assert.equal(forbiddenCreateEvent.payload.error.code, 'FORBIDDEN');

  const forbiddenBooking = await request(baseUrl, '/api/bookings', {
    method: 'POST',
    token: organizer.payload.token,
    body: { tierId: 'missing-tier', quantity: 1 }
  });
  assert.equal(forbiddenBooking.response.status, 403);
  assert.equal(forbiddenBooking.payload.error.code, 'FORBIDDEN');
});

test('attendees cannot read or cancel another attendee booking and organizers cannot edit another event', async (t) => {
  const baseUrl = await startTestServer(t);
  const organizer = await signup(baseUrl, 'owner@example.test', 'organizer');
  const otherOrganizer = await signup(baseUrl, 'other-organizer@example.test', 'organizer');
  const attendee = await signup(baseUrl, 'buyer@example.test');
  const anotherAttendee = await signup(baseUrl, 'someone-else@example.test');

  const createdEvent = await request(baseUrl, '/api/events', {
    method: 'POST',
    token: organizer.payload.token,
    body: {
      title: 'Private booking test',
      city: 'Lagos',
      venue: 'Test Hall',
      date: '2027-05-12'
    }
  });
  assert.equal(createdEvent.response.status, 201);

  const createdTier = await request(baseUrl, `/api/events/${createdEvent.payload.id}/tiers`, {
    method: 'POST',
    token: organizer.payload.token,
    body: { name: 'General', capacity: 5, priceCents: 5000 }
  });
  assert.equal(createdTier.response.status, 201);

  const published = await request(baseUrl, `/api/events/${createdEvent.payload.id}/publish`, {
    method: 'POST',
    token: organizer.payload.token
  });
  assert.equal(published.response.status, 200);

  const wrongOrganizer = await request(baseUrl, `/api/events/${createdEvent.payload.id}/publish`, {
    method: 'POST',
    token: otherOrganizer.payload.token
  });
  assert.equal(wrongOrganizer.response.status, 403);
  assert.equal(wrongOrganizer.payload.error.code, 'FORBIDDEN');

  const booking = await request(baseUrl, '/api/bookings', {
    method: 'POST',
    token: attendee.payload.token,
    body: { tierId: createdTier.payload.id, quantity: 1 }
  });
  assert.equal(booking.response.status, 201);

  const ownBooking = await request(baseUrl, `/api/bookings/${booking.payload.reference}`, {
    token: attendee.payload.token
  });
  assert.equal(ownBooking.response.status, 200);
  assert.equal(ownBooking.payload.reference, booking.payload.reference);

  const privateBooking = await request(baseUrl, `/api/bookings/${booking.payload.reference}`, {
    token: anotherAttendee.payload.token
  });
  assert.equal(privateBooking.response.status, 404);
  assert.equal(privateBooking.payload.error.code, 'NOT_FOUND');

  const forbiddenCancel = await request(
    baseUrl,
    `/api/bookings/${booking.payload.reference}/cancel`,
    { method: 'POST', token: anotherAttendee.payload.token }
  );
  assert.equal(forbiddenCancel.response.status, 404);
  assert.equal(forbiddenCancel.payload.error.code, 'NOT_FOUND');
});
