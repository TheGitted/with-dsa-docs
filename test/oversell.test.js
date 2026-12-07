import assert from 'node:assert/strict';
import test from 'node:test';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import {
  addTicketTier,
  createEvent,
  publishEvent
} from '../src/services/eventService.js';
import { createBooking } from '../src/services/bookingService.js';

test('50 simultaneous SQLite bookings for one seat yield one success and 49 SOLD_OUT', async () => {
  const repository = createSqliteRepository({ path: ':memory:' });

  try {
    const event = await createEvent(repository, 'organizer', {
      title: 'One Seat',
      city: 'Lagos',
      venue: 'Test Arena',
      date: '2027-06-12'
    });
    const tier = await addTicketTier(repository, 'organizer', event.id, {
      name: 'General admission',
      capacity: 1,
      priceCents: 2500
    });
    await publishEvent(repository, 'organizer', event.id);

    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, index) => createBooking(
        repository,
        `attendee-${index}`,
        { tierId: tier.id, quantity: 1 }
      ))
    );
    const succeeded = results.filter((result) => result.status === 'fulfilled');
    const soldOut = results.filter((result) => (
      result.status === 'rejected' && result.reason.code === 'SOLD_OUT'
    ));
    const unexpected = results.filter((result) => (
      result.status === 'rejected' && result.reason.code !== 'SOLD_OUT'
    ));

    assert.equal(succeeded.length, 1);
    assert.equal(soldOut.length, 49);
    assert.deepEqual(unexpected, []);
    assert.equal((await repository.findTierById(tier.id)).sold, 1);
    assert.equal((await repository.listBookings()).length, 1);
  } finally {
    repository.close();
  }
});
