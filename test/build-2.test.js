import assert from 'node:assert/strict';
import test from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  listEventSummaries,
  publishEvent,
  unpublishEvent
} from '../src/domain/inventory.js';
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';
import { mergeSort } from '../src/domain/sorting.js';

function expectDomainError(operation, code) {
  assert.throws(operation, (error) => error instanceof DomainError && error.code === code);
}

function createEventWithDetails(store, {
  title,
  city = 'Lagos',
  venue = 'Main Hall',
  date = '2026-12-05',
  tiers = [],
  published = true
}) {
  const event = createEvent(store, { title, city, venue, date });
  const eventTiers = published && tiers.length === 0
    ? [{ name: 'General', priceCents: 100, capacity: 10 }]
    : tiers;

  for (const tier of eventTiers) {
    addTier(store, event.id, tier);
  }

  if (published) {
    publishEvent(store, event.id);
  }

  return event;
}

function eventSummaries(eventDefinitions) {
  const store = createStore();

  for (const definition of eventDefinitions) {
    createEventWithDetails(store, definition);
  }

  return listEventSummaries(store, { publishedOnly: false });
}

test('S02: creates a complete draft with a new id hidden from the public list', () => {
  const store = createStore();
  const event = createEvent(store, {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2026-12-05'
  });

  assert.ok(event.id);
  assert.equal(event.title, 'Lagos Tech Meetup');
  assert.equal(event.city, 'Lagos');
  assert.equal(event.venue, 'Civic Centre');
  assert.equal(event.date, '2026-12-05');
  assert.equal(event.published, false);
  assert.deepEqual(listEventSummaries(store), []);
});

test('S02: rejects a missing title, missing city, or unreal date without saving', () => {
  const invalidEvents = [
    { city: 'Lagos', venue: 'Hall', date: '2026-12-05' },
    { title: 'Meetup', venue: 'Hall', date: '2026-12-05' },
    { title: 'Meetup', city: 'Lagos', venue: 'Hall', date: '2026-02-30' }
  ];

  for (const input of invalidEvents) {
    const store = createStore();
    expectDomainError(() => createEvent(store, input), 'VALIDATION');
    assert.equal(store.events.size, 0);
  }
});

test('S03: adds a tier with zero sold and the full capacity remaining', () => {
  const store = createStore();
  const event = createEvent(store, {
    title: 'Ticketed Event',
    city: 'Lagos',
    venue: 'Main Hall',
    date: '2026-12-05'
  });
  const tier = addTier(store, event.id, {
    name: 'General',
    priceCents: 500000,
    capacity: 100
  });

  assert.equal(tier.sold, 0);
  assert.equal(tier.seatsLeft, 100);
});

test('S03: rejects fractional prices and capacities below one', () => {
  const store = createStore();
  const event = createEvent(store, {
    title: 'Ticketed Event',
    city: 'Lagos',
    venue: 'Main Hall',
    date: '2026-12-05'
  });

  expectDomainError(
    () => addTier(store, event.id, { name: 'Fractional', priceCents: 1.5, capacity: 1 }),
    'VALIDATION'
  );
  expectDomainError(
    () => addTier(store, event.id, { name: 'No seats', priceCents: 100, capacity: 0 }),
    'VALIDATION'
  );
  assert.equal(store.tiers.size, 0);
});

test('S03: adding a tier to a missing event returns NOT_FOUND', () => {
  expectDomainError(
    () => addTier(createStore(), 'missing-event', { name: 'General', priceCents: 100, capacity: 1 }),
    'NOT_FOUND'
  );
});

test('S04: publishing requires at least one tier and then exposes the event publicly', () => {
  const store = createStore();
  const event = createEvent(store, {
    title: 'New Event',
    city: 'Lagos',
    venue: 'Main Hall',
    date: '2026-12-05'
  });

  expectDomainError(() => publishEvent(store, event.id), 'INVALID_STATE');
  assert.equal(event.published, false);
  assert.deepEqual(listEventSummaries(store), []);

  addTier(store, event.id, { name: 'General', priceCents: 100, capacity: 10 });
  publishEvent(store, event.id);
  assert.equal(event.published, true);
  assert.equal(listEventSummaries(store)[0].id, event.id);
});

test('S04: switching an event back to draft hides it from public listings', () => {
  const store = createStore();
  const event = createEventWithDetails(store, {
    title: 'Published Event',
    tiers: [{ name: 'General', priceCents: 100, capacity: 10 }]
  });

  unpublishEvent(store, event.id);

  assert.equal(event.published, false);
  assert.deepEqual(listEventSummaries(store), []);
  assert.equal(listEventSummaries(store, { publishedOnly: false })[0].id, event.id);
});

test('S05: searches title and venue text without case sensitivity', () => {
  const summaries = eventSummaries([
    { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Arts Centre' },
    { title: 'Tech Meetup', city: 'Lagos', venue: 'Jazz Hall' },
    { title: 'Comedy Night', city: 'Lagos', venue: 'Studio' }
  ]);

  assert.deepEqual(
    filterEvents(summaries, { q: 'JAZZ' }).map((event) => event.title),
    ['Abuja Jazz Night', 'Tech Meetup']
  );
});

test('S05: filters by exact city while ignoring capitalization', () => {
  const summaries = eventSummaries([
    { title: 'Lagos One', city: 'Lagos' },
    { title: 'Lagos Two', city: 'LAGOS' },
    { title: 'Abuja One', city: 'Abuja' }
  ]);

  assert.deepEqual(
    filterEvents(summaries, { city: 'lagos' }).map((event) => event.title),
    ['Lagos One', 'Lagos Two']
  );
});

test('S05: filters by cheapest tier price, excludes no-tier events, and sorts cheapest first', () => {
  const summaries = eventSummaries([
    {
      title: 'Mid-price',
      tiers: [
        { name: 'Premium', priceCents: 700, capacity: 10 },
        { name: 'General', priceCents: 350, capacity: 10 }
      ]
    },
    { title: 'Cheap', tiers: [{ name: 'General', priceCents: 200, capacity: 10 }] },
    { title: 'Too expensive', tiers: [{ name: 'General', priceCents: 500, capacity: 10 }] },
    { title: 'No tiers', published: false }
  ]);

  const withinBudget = filterEvents(summaries, { maxPriceCents: 400 });
  assert.deepEqual(
    sortEvents(withinBudget, 'price').map((event) => event.title),
    ['Cheap', 'Mid-price']
  );
  assert.deepEqual(
    sortEvents(summaries, 'price').map((event) => event.title),
    ['Cheap', 'Mid-price', 'Too expensive', 'No tiers']
  );
  assert.equal(filterEvents(summaries, { maxPriceCents: 400 }).some((event) => event.title === 'No tiers'), false);
});

test('S05: sorts dates earliest first and breaks same-date ties by title', () => {
  const summaries = eventSummaries([
    { title: 'Zulu Same Day', date: '2026-12-06' },
    { title: 'Earlier', date: '2026-12-05' },
    { title: 'Alpha Same Day', date: '2026-12-06' }
  ]);

  assert.deepEqual(
    sortEvents(summaries, 'date').map((event) => event.title),
    ['Earlier', 'Alpha Same Day', 'Zulu Same Day']
  );
});

test('S05: breaks remaining date ties by id and sorts availability with the fullest event first', () => {
  const sameTitle = eventSummaries([
    { title: 'Same title', date: '2026-12-05' },
    { title: 'Same title', date: '2026-12-05' }
  ]);
  const sameTitleSorted = sortEvents(sameTitle, 'date');
  assert.ok(sameTitleSorted[0].id < sameTitleSorted[1].id);

  const summaries = eventSummaries([
    { title: 'Two seats', tiers: [{ name: 'General', priceCents: 100, capacity: 2 }] },
    { title: 'Five seats', tiers: [{ name: 'General', priceCents: 100, capacity: 5 }] },
    { title: 'Unavailable', tiers: [{ name: 'General', priceCents: 100, capacity: 1 }] }
  ]);
  summaries.find((event) => event.title === 'Unavailable').tiers[0].seatsLeft = 0;

  assert.deepEqual(
    sortEvents(summaries, 'availability').map((event) => event.title),
    ['Five seats', 'Two seats', 'Unavailable']
  );
  assert.deepEqual(
    filterEvents(summaries, { onlyAvailable: true }).map((event) => event.title),
    ['Two seats', 'Five seats']
  );
});

test('S05: a date-only upper bound includes events throughout that day', () => {
  const summaries = eventSummaries([
    { title: 'Five PM', date: '2026-12-05T17:00:00Z' },
    { title: 'Next Day', date: '2026-12-06T00:00:00Z' }
  ]);

  assert.deepEqual(
    filterEvents(summaries, { to: '2026-12-05' }).map((event) => event.title),
    ['Five PM']
  );
});

test('S05: bad dates, fractional prices, and unknown sorts return VALIDATION', () => {
  const summaries = eventSummaries([{ title: 'Event' }]);

  expectDomainError(() => filterEvents(summaries, { from: 'not-a-date' }), 'VALIDATION');
  expectDomainError(() => filterEvents(summaries, { maxPriceCents: 10.5 }), 'VALIDATION');
  expectDomainError(() => sortEvents(summaries, 'popular'), 'VALIDATION');
});

test('S05: searching, filtering, and sorting leave their input list unchanged', () => {
  const summaries = eventSummaries([
    { title: 'Later', date: '2026-12-06', tiers: [{ name: 'General', priceCents: 200, capacity: 5 }] },
    { title: 'Earlier', date: '2026-12-05', tiers: [{ name: 'General', priceCents: 100, capacity: 5 }] }
  ]);
  const original = JSON.stringify(summaries);
  const filtered = filterEvents(summaries, { city: 'Lagos' });
  const sorted = sortEvents(summaries, 'date');
  const searched = searchEvents(summaries, { q: 'earlier' }, 'date');

  assert.notStrictEqual(filtered, summaries);
  assert.notStrictEqual(sorted, summaries);
  assert.notStrictEqual(searched, summaries);
  assert.equal(JSON.stringify(summaries), original);
});

test('S06: booking two seats creates a pending whole-cent booking and leaves one seat', () => {
  const store = createStore();
  const event = createEventWithDetails(store, {
    title: 'Published Event',
    tiers: [{ name: 'General', priceCents: 1250, capacity: 3 }]
  });
  const tier = store.tiers.get(event.tierIds[0]);
  const booking = bookTickets(store, { tierId: tier.id, attendeeName: 'Ada', quantity: 2 });

  assert.equal(booking.status, 'PENDING');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.totalCents, 2500);
  assert.equal(tier.seatsLeft, 1);
});

test('S06: draft events cannot consume inventory or create bookings', () => {
  const store = createStore();
  const event = createEventWithDetails(store, {
    title: 'Draft Event',
    published: false,
    tiers: [{ name: 'General', priceCents: 100, capacity: 3 }]
  });
  const tier = store.tiers.get(event.tierIds[0]);

  expectDomainError(
    () => bookTickets(store, { tierId: tier.id, attendeeName: 'Ada', quantity: 1 }),
    'INVALID_STATE'
  );
  assert.equal(tier.sold, 0);
  assert.equal(tier.seatsLeft, 3);
  assert.equal(store.bookings.size, 0);
  assert.equal(store.bookingsByReference.size, 0);
});

test('S06: a sold-out booking throws SOLD_OUT without changing inventory or bookings', () => {
  const store = createStore();
  const event = createEventWithDetails(store, {
    title: 'Published Event',
    tiers: [{ name: 'General', priceCents: 100, capacity: 3 }]
  });
  const tier = store.tiers.get(event.tierIds[0]);
  bookTickets(store, { tierId: tier.id, attendeeName: 'Ada', quantity: 2 });
  const bookingCount = store.bookings.size;
  const referenceCount = store.bookingsByReference.size;

  expectDomainError(
    () => bookTickets(store, { tierId: tier.id, attendeeName: 'Bayo', quantity: 2 }),
    'SOLD_OUT'
  );
  assert.equal(tier.sold, 2);
  assert.equal(tier.seatsLeft, 1);
  assert.equal(store.bookings.size, bookingCount);
  assert.equal(store.bookingsByReference.size, referenceCount);
});

test('S06: quantities outside 1 through 10 return VALIDATION', () => {
  const store = createStore();
  const event = createEventWithDetails(store, {
    title: 'Published Event',
    tiers: [{ name: 'General', priceCents: 100, capacity: 20 }]
  });
  const tierId = event.tierIds[0];

  for (const quantity of [0, -1, 1.5, 11]) {
    expectDomainError(
      () => bookTickets(store, { tierId, attendeeName: 'Ada', quantity }),
      'VALIDATION'
    );
  }

  assert.equal(store.bookings.size, 0);
});

test('mergeSort is stable, returns a new list, and does not mutate its input', () => {
  const items = [
    { key: 2, label: 'first-two' },
    { key: 1, label: 'one' },
    { key: 2, label: 'second-two' }
  ];
  const original = items.slice();
  const result = mergeSort(items, (left, right) => left.key - right.key);

  assert.notStrictEqual(result, items);
  assert.deepEqual(result.map((item) => item.label), ['one', 'first-two', 'second-two']);
  assert.deepEqual(items, original);
});

test('search and merge sort handle empty lists and sorting rejects invalid inputs', () => {
  const empty = [];
  const sorted = mergeSort(empty, () => 0);

  assert.notStrictEqual(sorted, empty);
  assert.deepEqual(sorted, []);
  assert.deepEqual(filterEvents(empty), []);
  assert.deepEqual(sortEvents(empty, 'date'), []);
  assert.deepEqual(searchEvents(empty, {}, 'date'), []);
  expectDomainError(() => mergeSort({}, () => 0), 'VALIDATION');
  expectDomainError(() => mergeSort([1, 2], null), 'VALIDATION');
  expectDomainError(() => mergeSort([1, 2], () => Number.NaN), 'VALIDATION');
});

test('all inventory domain error codes remain explicit', () => {
  const store = createStore();
  const event = createEventWithDetails(store, {
    title: 'Published Event',
    tiers: [{ name: 'General', priceCents: 100, capacity: 1 }]
  });
  const tier = store.tiers.get(event.tierIds[0]);
  const booking = bookTickets(store, { tierId: tier.id, attendeeName: 'Ada', quantity: 1 });

  cancelBooking(store, booking.reference);
  expectDomainError(() => cancelBooking(store, booking.reference), 'ALREADY_CANCELLED');

  const secondBooking = bookTickets(store, { tierId: tier.id, attendeeName: 'Bayo', quantity: 1 });
  tier.sold = 0;
  expectDomainError(() => cancelBooking(store, secondBooking.reference), 'INVARIANT');

  event.tierIds.push('missing-tier');
  expectDomainError(() => listEventSummaries(store, { publishedOnly: false }), 'INVARIANT');
});
