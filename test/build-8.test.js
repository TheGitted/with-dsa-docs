import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { DomainError } from '../src/domain/errors.js';
import { createClock } from '../src/lib/clock.js';
import { mockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { signToken } from '../src/lib/token.js';
import { BOOKING_HOLD_DURATION_MS, WAITLIST_OFFER_DURATION_MS } from '../src/lib/timing.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { runMaintenance } from '../src/jobs/maintenance.js';
import { startServer } from '../src/server.js';
import { addTicketTier, createEvent, publishEvent } from '../src/services/eventService.js';
import {
  cancelBooking,
  createBooking,
  payForBooking
} from '../src/services/bookingService.js';
import {
  acceptWaitlistOffer,
  joinWaitlist,
  listWaitlistOffers
} from '../src/services/waitlistService.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const TEST_SECRET = 'build-eight-tests-only-secret-key';
process.env.JWT_SECRET = TEST_SECRET;
process.env.TICKET_SIGNING_SECRET = 'build-nine-build8-tests-secret-key';

async function createTier(repository, clock, { capacity = 1, startsInDays = 30 } = {}) {
  const event = await createEvent(repository, 'organizer', {
    title: 'Build 8 Event',
    city: 'Lagos',
    venue: 'Test Hall',
    date: new Date(clock.now() + startsInDays * DAY_MS).toISOString()
  });
  const tier = await addTicketTier(repository, 'organizer', event.id, {
    name: 'General',
    capacity,
    priceCents: 101
  });
  await publishEvent(repository, 'organizer', event.id);
  return { event, tier };
}

function assertCode(operation, code) {
  assert.throws(operation, (error) => error instanceof DomainError && error.code === code);
}

async function assertRejectedCode(operation, code) {
  await assert.rejects(
    operation,
    (error) => error instanceof DomainError && error.code === code
  );
}

test('refund policy honors every exact boundary and floors half-cent refunds', () => {
  const startsAt = Date.UTC(2027, 0, 20, 12);
  const amountCents = 999;

  assert.equal(calculateRefund({
    amountCents,
    startsAt: new Date(startsAt).toISOString(),
    now: startsAt - 7 * DAY_MS
  }), 999);
  assert.equal(calculateRefund({
    amountCents,
    startsAt: new Date(startsAt).toISOString(),
    now: startsAt - (6 * DAY_MS + 23 * 60 * 60 * 1000)
  }), 499);
  assert.equal(calculateRefund({
    amountCents,
    startsAt: new Date(startsAt).toISOString(),
    now: startsAt - 2 * DAY_MS
  }), 499);
  assert.equal(calculateRefund({
    amountCents,
    startsAt: new Date(startsAt).toISOString(),
    now: startsAt - (1 * DAY_MS + 23 * 60 * 60 * 1000)
  }), 0);

  assertCode(() => calculateRefund({
    amountCents,
    startsAt: new Date(startsAt).toISOString(),
    now: startsAt
  }), 'EVENT_STARTED');
  assertCode(() => calculateRefund({
    amountCents: 1.5,
    startsAt: new Date(startsAt).toISOString(),
    now: startsAt - DAY_MS
  }), 'VALIDATION');
});

test('paid cancellation uses a status compare-and-set and releases seats only once', async () => {
  let now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  const repository = createSqliteRepository({ path: ':memory:' });
  const refunds = [];

  try {
    const { tier } = await createTier(repository, clock, { capacity: 2 });
    const booking = await createBooking(repository, 'attendee-a', {
      tierId: tier.id,
      quantity: 2
    }, { clock });
    await payForBooking(repository, mockPaymentGateway, 'attendee-a', booking.reference, { clock });
    const gateway = {
      async refund(details) {
        refunds.push(details);
        return mockPaymentGateway.refund(details);
      }
    };

    const results = await Promise.allSettled([
      cancelBooking(repository, gateway, 'attendee-a', booking.reference, { clock }),
      cancelBooking(repository, gateway, 'attendee-a', booking.reference, { clock })
    ]);

    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => (
      result.status === 'rejected' && result.reason.code === 'INVALID_TRANSITION'
    )).length, 1);
    assert.deepEqual(refunds, [{
      reference: booking.reference,
      amountCents: booking.totalCents
    }]);
    assert.equal((await repository.findBookingByReference(booking.reference)).status, 'REFUNDED');
    assert.equal((await repository.findTierById(tier.id)).sold, 0);
  } finally {
    repository.close();
  }
});

test('waitlist is FIFO, rejects open tiers and duplicates, and holds offered seats', async (t) => {
  let now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  const repository = createSqliteRepository({ path: ':memory:' });
  t.after(() => repository.close());
  const { tier } = await createTier(repository, clock);

  await assertRejectedCode(
    joinWaitlist(repository, 'early', { tierId: tier.id, quantity: 1 }, { clock }),
    'NOT_SOLD_OUT'
  );

  const booking = await createBooking(repository, 'original-buyer', {
    tierId: tier.id,
    quantity: 1
  }, { clock });
  await joinWaitlist(repository, 'attendee-a', { tierId: tier.id, quantity: 1 }, { clock });
  const second = await joinWaitlist(
    repository,
    'attendee-b',
    { tierId: tier.id, quantity: 1 },
    { clock }
  );
  await joinWaitlist(repository, 'attendee-c', { tierId: tier.id, quantity: 1 }, { clock });
  await assertRejectedCode(
    joinWaitlist(repository, 'attendee-a', { tierId: tier.id, quantity: 1 }, { clock }),
    'ALREADY_ON_WAITLIST'
  );

  await cancelBooking(repository, mockPaymentGateway, 'original-buyer', booking.reference, { clock });
  const offersA = await listWaitlistOffers(repository, 'attendee-a');
  const offersB = await listWaitlistOffers(repository, 'attendee-b');
  const offersC = await listWaitlistOffers(repository, 'attendee-c');

  assert.equal(offersA.length, 1);
  assert.equal(offersA[0].status, 'offered');
  assert.equal(offersA[0].offerExpiresAt, now + WAITLIST_OFFER_DURATION_MS);
  assert.deepEqual(offersB, []);
  assert.deepEqual(offersC, []);
  assert.equal((await repository.findTierById(tier.id)).sold, 1);

  now += WAITLIST_OFFER_DURATION_MS + 1;
  const maintenanceResult = await runMaintenance(repository, { clock });
  assert.equal(maintenanceResult.expiredOffers, 1);
  assert.equal((await repository.findWaitlistEntry(offersA[0].id)).status, 'expired');
  assert.equal((await repository.findWaitlistEntry(second.id)).status, 'offered');
  assert.equal((await repository.findTierById(tier.id)).sold, 1);

  await assertRejectedCode(
    acceptWaitlistOffer(repository, 'attendee-a', offersA[0].id, { clock }),
    'OFFER_EXPIRED'
  );
  const acceptedBooking = await acceptWaitlistOffer(repository, 'attendee-b', second.id, { clock });
  assert.equal(acceptedBooking.userId, 'attendee-b');
  assert.equal(acceptedBooking.status, 'PENDING');
  assert.equal((await repository.findTierById(tier.id)).sold, 1);
});

test('maintenance expires old pending bookings once and offers their seats', async () => {
  let now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  const repository = createMemoryRepository();
  const { tier } = await createTier(repository, clock, { capacity: 3 });
  const paidBooking = await createBooking(repository, 'paid-attendee', {
    tierId: tier.id,
    quantity: 1
  }, { clock });
  await payForBooking(repository, mockPaymentGateway, 'paid-attendee', paidBooking.reference, { clock });
  const pendingBooking = await createBooking(repository, 'pending-attendee', {
    tierId: tier.id,
    quantity: 2
  }, { clock });
  const waiter = await joinWaitlist(repository, 'waiter', {
    tierId: tier.id,
    quantity: 1
  }, { clock });

  now += BOOKING_HOLD_DURATION_MS + 1;
  const firstRun = await runMaintenance(repository, { clock });
  assert.equal(firstRun.expiredBookings.length, 1);
  assert.equal(firstRun.expiredBookings[0].reference, pendingBooking.reference);
  assert.equal(firstRun.expiredBookings[0].status, 'CANCELLED');
  assert.equal((await repository.findBookingByReference(paidBooking.reference)).status, 'PAID');
  assert.equal((await repository.findTierById(tier.id)).sold, 2);
  assert.equal((await repository.findWaitlistEntry(waiter.id)).status, 'offered');

  const secondRun = await runMaintenance(repository, { clock });
  assert.equal(secondRun.expiredBookings.length, 0);
  assert.equal((await repository.findTierById(tier.id)).sold, 2);
  await assertRejectedCode(
    payForBooking(repository, mockPaymentGateway, 'pending-attendee', pendingBooking.reference, { clock }),
    'BOOKING_EXPIRED'
  );
});

test('waitlist HTTP routes join, list and accept an offer', async (t) => {
  const now = Date.UTC(2027, 0, 1);
  const clock = createClock(() => now);
  const repository = createMemoryRepository();
  const { tier } = await createTier(repository, clock);
  const initialBooking = await createBooking(repository, 'initial-buyer', {
    tierId: tier.id,
    quantity: 1
  }, { clock });
  const server = startServer(0, { repository, clock });
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = signToken({
    id: 'waitlist-attendee',
    email: 'waitlist-attendee@example.test',
    role: 'attendee'
  }, { secret: TEST_SECRET });
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json'
  };

  const joined = await fetch(`${baseUrl}/api/waitlist`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ tierId: tier.id, quantity: 1 })
  });
  assert.equal(joined.status, 201);
  const entry = await joined.json();

  const duplicate = await fetch(`${baseUrl}/api/waitlist`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ tierId: tier.id, quantity: 1 })
  });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error.code, 'ALREADY_ON_WAITLIST');

  await cancelBooking(repository, mockPaymentGateway, 'initial-buyer', initialBooking.reference, { clock });
  const listed = await fetch(`${baseUrl}/api/waitlist`, { headers });
  assert.equal(listed.status, 200);
  const [offer] = await listed.json();
  assert.equal(offer.id, entry.id);

  const accepted = await fetch(`${baseUrl}/api/waitlist/${entry.id}/accept`, {
    method: 'POST',
    headers
  });
  assert.equal(accepted.status, 201);
  assert.equal((await accepted.json()).status, 'pending');
  assert.equal((await repository.findTierById(tier.id)).sold, 1);
});
