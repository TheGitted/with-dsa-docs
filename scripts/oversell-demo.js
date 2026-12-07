import { DomainError } from '../src/domain/errors.js';
import { bookTickets as legacyBookTickets } from '../src/domain/inventory.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import {
  addTicketTier,
  createEvent,
  publishEvent
} from '../src/services/eventService.js';
import { createBooking } from '../src/services/bookingService.js';
import { loadDomainStore } from '../src/services/domainStore.js';

const RACING_ATTENDEES = 50;
const INITIAL_CAPACITY = 10;
const ALREADY_BOOKED = INITIAL_CAPACITY - 1;
const EVENT_INPUT = {
  title: 'Last Seat Race',
  city: 'Lagos',
  venue: 'Test Arena',
  date: '2027-06-12'
};
const TIER_INPUT = {
  name: 'General admission',
  capacity: INITIAL_CAPACITY,
  priceCents: 2500
};

async function prepareLastSeat(repository, prefix) {
  const organizerId = `${prefix}-organizer`;
  const event = await createEvent(repository, organizerId, EVENT_INPUT);
  const tier = await addTicketTier(repository, organizerId, event.id, TIER_INPUT);
  await publishEvent(repository, organizerId, event.id);

  for (let index = 0; index < ALREADY_BOOKED; index += 1) {
    await createBooking(repository, `${prefix}-early-${index}`, {
      tierId: tier.id,
      quantity: 1
    });
  }

  return tier.id;
}

async function bookUsingLegacyReadCheckWrite(repository, tierId, attendeeId) {
  const store = await loadDomainStore(repository);
  const booking = legacyBookTickets(store, {
    tierId,
    attendeeName: attendeeId,
    quantity: 1
  });
  booking.userId = attendeeId;
  await repository.saveTier(store.tiers.get(tierId));
  await repository.saveBooking(booking);
}

async function runRace(book) {
  const outcomes = await Promise.allSettled(
    Array.from({ length: RACING_ATTENDEES }, (_, index) => book(`racer-${index}`))
  );
  const soldOut = outcomes.filter((outcome) => (
    outcome.status === 'rejected'
    && outcome.reason instanceof DomainError
    && outcome.reason.code === 'SOLD_OUT'
  )).length;
  const unexpected = outcomes.find((outcome) => (
    outcome.status === 'rejected'
    && !(outcome.reason instanceof DomainError && outcome.reason.code === 'SOLD_OUT')
  ));

  if (unexpected) {
    throw unexpected.reason;
  }

  return {
    succeeded: outcomes.length - soldOut,
    soldOut
  };
}

const memoryRepository = createMemoryRepository();
const memoryTierId = await prepareLastSeat(memoryRepository, 'before');
const before = await runRace((attendeeId) => (
  bookUsingLegacyReadCheckWrite(memoryRepository, memoryTierId, attendeeId)
));
const memoryTier = await memoryRepository.findTierById(memoryTierId);
const memoryBookingCount = (await memoryRepository.listBookings()).length;

console.log('Before: memory read/check/write');
console.log(`Successful new bookings: ${before.succeeded}`);
console.log(`SOLD_OUT responses: ${before.soldOut}`);
console.log(`Total bookings for ${memoryTier.sold} seats sold: ${memoryBookingCount}`);

const sqliteRepository = createSqliteRepository({ path: ':memory:' });

try {
  const sqliteTierId = await prepareLastSeat(sqliteRepository, 'after');
  const after = await runRace((attendeeId) => (
    createBooking(sqliteRepository, `after-${attendeeId}`, {
      tierId: sqliteTierId,
      quantity: 1
    })
  ));
  const sqliteTier = await sqliteRepository.findTierById(sqliteTierId);
  const sqliteBookingCount = (await sqliteRepository.listBookings()).length;

  console.log('After: atomic SQLite reservation');
  console.log(`Successful new bookings: ${after.succeeded}`);
  console.log(`SOLD_OUT responses: ${after.soldOut}`);
  console.log(`Total bookings for ${sqliteTier.sold} seats sold: ${sqliteBookingCount}`);
} finally {
  sqliteRepository.close();
}
