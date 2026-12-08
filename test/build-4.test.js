import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { startServer } from '../src/server.js';
import { charge, refund } from '../src/lib/mockPaymentGateway.js';
import { signToken } from '../src/lib/token.js';

const TEST_SECRET = 'build-seven-tests-only-secret-key';
process.env.JWT_SECRET = TEST_SECRET;
process.env.TICKET_SIGNING_SECRET = 'build-nine-ticket-tests-secret-key';

async function startTestServer(t, dependencies = {}) {
  const server = startServer(0, dependencies);
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function sendJson(baseUrl, path, { method = 'POST', userId, body } = {}) {
  const headers = { 'content-type': 'application/json' };

  if (userId !== undefined) {
    const role = userId === 'org-1' || userId === 'someone-else'
      ? 'organizer'
      : 'attendee';
    const token = signToken({
      id: userId,
      email: `${userId}@example.test`,
      role
    }, { secret: TEST_SECRET });
    headers.authorization = `Bearer ${token}`;
  }

  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

test('REST API creates, publishes, searches, books, pays and cancels through HTTP', async (t) => {
  const repository = createMemoryRepository();
  const gatewayCalls = [];
  const refundCalls = [];
  const paymentGateway = {
    async charge(options) {
      gatewayCalls.push(options);
      return charge(options);
    },
    async refund(options) {
      refundCalls.push(options);
      return refund(options);
    }
  };
  const baseUrl = await startTestServer(t, { repository, paymentGateway });

  const created = await sendJson(baseUrl, '/api/events', {
    userId: 'org-1',
    body: {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Landmark Centre',
      date: '2027-12-05T17:00:00Z'
    }
  });
  assert.equal(created.status, 201);
  const event = await created.json();
  assert.equal(event.published, false);

  const tierResponse = await sendJson(baseUrl, `/api/events/${event.id}/tiers`, {
    userId: 'org-1',
    body: { name: 'General', priceCents: 500000, capacity: 10 }
  });
  assert.equal(tierResponse.status, 201);
  const tier = await tierResponse.json();
  assert.equal(tier.sold, 0);
  assert.equal(tier.seatsLeft, 10);

  const wrongOrganizer = await sendJson(baseUrl, `/api/events/${event.id}/publish`, {
    userId: 'someone-else'
  });
  assert.equal(wrongOrganizer.status, 403);
  assert.equal((await wrongOrganizer.json()).error.code, 'FORBIDDEN');

  const published = await sendJson(baseUrl, `/api/events/${event.id}/publish`, {
    userId: 'org-1'
  });
  assert.equal(published.status, 200);
  assert.equal((await published.json()).published, true);

  const events = await sendJson(
    baseUrl,
    '/api/events?city=lagos&maxPriceCents=600000&sortBy=price',
    { method: 'GET' }
  );
  assert.equal(events.status, 200);
  assert.equal((await events.json())[0].id, event.id);

  const bookingResponse = await sendJson(baseUrl, '/api/bookings', {
    userId: 'ada',
    body: { tierId: tier.id, quantity: 2 }
  });
  assert.equal(bookingResponse.status, 201);
  const booking = await bookingResponse.json();
  assert.equal(booking.status, 'pending');
  assert.equal(booking.totalCents, 1000000);

  const declined = await sendJson(baseUrl, `/api/bookings/${booking.reference}/pay`, {
    userId: 'ada',
    body: { decline: true, cardNumber: 'must-not-reach-gateway' }
  });
  assert.equal(declined.status, 402);
  assert.equal((await declined.json()).error.code, 'PAYMENT_DECLINED');
  assert.equal((await repository.findBookingByReference(booking.reference)).status, 'PENDING');
  assert.deepEqual(gatewayCalls, [{ decline: true }]);

  const unauthorizedPay = await sendJson(baseUrl, `/api/bookings/${booking.reference}/pay`, {
    userId: 'another-attendee',
    body: { decline: false }
  });
  assert.equal(unauthorizedPay.status, 404);
  assert.equal((await unauthorizedPay.json()).error.code, 'NOT_FOUND');
  assert.equal(gatewayCalls.length, 1);

  const paid = await sendJson(baseUrl, `/api/bookings/${booking.reference}/pay`, {
    userId: 'ada',
    body: { decline: false }
  });
  assert.equal(paid.status, 200);
  assert.equal((await paid.json()).status, 'paid');
  assert.deepEqual(gatewayCalls, [{ decline: true }, { decline: false }]);

  const duplicatePayment = await sendJson(baseUrl, `/api/bookings/${booking.reference}/pay`, {
    userId: 'ada',
    body: { decline: false }
  });
  assert.equal(duplicatePayment.status, 409);
  assert.equal((await duplicatePayment.json()).error.code, 'INVALID_TRANSITION');
  assert.equal(gatewayCalls.length, 2);

  const unpaidBookingResponse = await sendJson(baseUrl, '/api/bookings', {
    userId: 'ada',
    body: { tierId: tier.id, quantity: 1 }
  });
  const unpaidBooking = await unpaidBookingResponse.json();
  const cancelled = await sendJson(
    baseUrl,
    `/api/bookings/${unpaidBooking.reference}/cancel`,
    { userId: 'ada' }
  );
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).status, 'cancelled');

  const paidCancellation = await sendJson(
    baseUrl,
    `/api/bookings/${booking.reference}/cancel`,
    { userId: 'ada' }
  );
  assert.equal(paidCancellation.status, 200);
  assert.equal((await paidCancellation.json()).status, 'refunded');
  assert.deepEqual(refundCalls, [{
    reference: booking.reference,
    amountCents: booking.totalCents
  }]);
});

test('REST API returns structured validation, authentication and not-found errors', async (t) => {
  const repository = createMemoryRepository();
  const baseUrl = await startTestServer(t, { repository });

  const unauthenticated = await sendJson(baseUrl, '/api/events', {
    body: {
      title: 'Event',
      city: 'Lagos',
      venue: 'Hall',
      date: '2026-12-05'
    }
  });
  assert.equal(unauthenticated.status, 401);
  assert.equal((await unauthenticated.json()).error.code, 'UNAUTHENTICATED');

  const invalidDate = await sendJson(baseUrl, '/api/events', {
    userId: 'org-1',
    body: {
      title: 'Event',
      city: 'Lagos',
      venue: 'Hall',
      date: '2026-02-30'
    }
  });
  assert.equal(invalidDate.status, 400);
  assert.equal((await invalidDate.json()).error.code, 'VALIDATION');
  assert.equal((await repository.listEvents()).length, 0);

  const missingEvent = await sendJson(baseUrl, '/api/events/missing/tiers', {
    userId: 'org-1',
    body: { name: 'General', priceCents: 100, capacity: 1 }
  });
  assert.equal(missingEvent.status, 404);
  assert.equal((await missingEvent.json()).error.code, 'NOT_FOUND');

  const invalidSearch = await sendJson(baseUrl, '/api/events?maxPriceCents=1.5', {
    method: 'GET'
  });
  assert.equal(invalidSearch.status, 400);
  assert.equal((await invalidSearch.json()).error.code, 'VALIDATION');

  const unknownRoute = await sendJson(baseUrl, '/api/does-not-exist', { method: 'GET' });
  assert.equal(unknownRoute.status, 404);
  const errorBody = await unknownRoute.json();
  assert.deepEqual(Object.keys(errorBody), ['error']);
  assert.deepEqual(Object.keys(errorBody.error).sort(), ['code', 'message']);
});
