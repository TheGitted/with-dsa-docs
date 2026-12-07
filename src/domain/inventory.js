import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';
import { parseIsoDate } from './dateUtils.js';

const MAX_TICKETS_PER_BOOKING = 10;

function assertStore(store) {
  if (
    store === null
    || typeof store !== 'object'
    || !(store.events instanceof Map)
    || !(store.tiers instanceof Map)
    || !(store.bookings instanceof Map)
    || !(store.bookingsByReference instanceof Map)
    || !(store.waitlists instanceof Map)
  ) {
    throw new DomainError('VALIDATION', 'A store created by createStore is required');
  }
}

function assertRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION', `${label} must be an object`);
  }
}

function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError('VALIDATION', `${label} must be a non-empty string`);
  }

  return value.trim();
}

function assertTicketQuantity(quantity) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
    throw new DomainError('VALIDATION', 'Ticket quantity must be an integer from 1 to 10');
  }
}

function getTier(store, tierId) {
  const validTierId = assertNonEmptyString(tierId, 'Tier id');
  const tier = store.tiers.get(validTierId);

  if (!tier) {
    throw new DomainError('NOT_FOUND', `Tier "${validTierId}" was not found`);
  }

  return tier;
}

function createUniqueId(map) {
  let id = newId();

  while (map.has(id)) {
    id = newId();
  }

  return id;
}

function createUniqueReference(store) {
  let reference = newReference();

  while (store.bookingsByReference.has(reference)) {
    reference = newReference();
  }

  return reference;
}

export function createStore() {
  return {
    events: new Map(),
    tiers: new Map(),
    bookings: new Map(),
    bookingsByReference: new Map(),
    waitlists: new Map()
  };
}

export function createEvent(store, input) {
  assertStore(store);
  assertRecord(input, 'Event');
  const title = assertNonEmptyString(input.title, 'Event title');
  const city = assertNonEmptyString(input.city, 'Event city');
  const venue = assertNonEmptyString(input.venue, 'Event venue');
  parseIsoDate(input.date, 'Event date');
  const event = {
    id: createUniqueId(store.events),
    title,
    name: title,
    city,
    venue,
    date: input.date,
    tierIds: [],
    published: false
  };

  store.events.set(event.id, event);
  return event;
}

export function addTier(store, eventId, input) {
  assertStore(store);
  const validEventId = assertNonEmptyString(eventId, 'Event id');
  const event = store.events.get(validEventId);

  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${validEventId}" was not found`);
  }

  assertRecord(input, 'Tier');
  const name = assertNonEmptyString(input.name, 'Tier name');
  const { capacity, priceCents } = input;

  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    throw new DomainError('VALIDATION', 'Tier capacity must be a positive safe integer');
  }

  if (!Number.isSafeInteger(priceCents) || priceCents < 0) {
    throw new DomainError('VALIDATION', 'Tier price must be a non-negative whole number of cents');
  }

  const tier = {
    id: createUniqueId(store.tiers),
    eventId: event.id,
    name,
    capacity,
    sold: 0,
    seatsLeft: capacity,
    priceCents
  };

  store.tiers.set(tier.id, tier);
  event.tierIds.push(tier.id);
  return tier;
}

export function createPendingBooking(store, input) {
  assertStore(store);
  assertRecord(input, 'Booking');
  const tier = getTier(store, input.tierId);
  const attendeeName = assertNonEmptyString(input.attendeeName, 'Attendee name');
  const { quantity } = input;
  assertTicketQuantity(quantity);
  const event = store.events.get(tier.eventId);

  if (!event) {
    throw new DomainError('INVARIANT', `Event "${tier.eventId}" for this tier could not be found`);
  }

  if (!event.published) {
    throw new DomainError('INVALID_STATE', 'Tickets cannot be booked for an unpublished event');
  }

  if (!Number.isSafeInteger(tier.priceCents * quantity)) {
    throw new DomainError('VALIDATION', 'Booking total must be a safe whole number of cents');
  }

  return {
    id: createUniqueId(store.bookings),
    reference: createUniqueReference(store),
    eventId: tier.eventId,
    tierId: tier.id,
    attendeeName,
    quantity,
    totalCents: tier.priceCents * quantity,
    status: 'PENDING'
  };
}

export function bookTickets(store, input) {
  const booking = createPendingBooking(store, input);
  const tier = store.tiers.get(booking.tierId);

  if (tier.capacity - tier.sold < booking.quantity) {
    throw new DomainError('SOLD_OUT', `Only ${tier.capacity - tier.sold} ticket(s) remain`);
  }

  tier.sold += booking.quantity;
  tier.seatsLeft -= booking.quantity;
  store.bookings.set(booking.id, booking);
  store.bookingsByReference.set(booking.reference, booking);
  return booking;
}

export function cancelBooking(store, reference) {
  assertStore(store);
  const validReference = assertNonEmptyString(reference, 'Booking reference');
  const booking = store.bookingsByReference.get(validReference);

  if (!booking) {
    throw new DomainError('NOT_FOUND', `Booking "${validReference}" was not found`);
  }

  if (booking.status === 'CANCELLED') {
    throw new DomainError('ALREADY_CANCELLED', `Booking "${validReference}" is already cancelled`);
  }

  const tier = store.tiers.get(booking.tierId);

  if (!tier || tier.sold < booking.quantity) {
    throw new DomainError('INVARIANT', 'Booking inventory could not be released safely');
  }

  tier.sold -= booking.quantity;
  tier.seatsLeft += booking.quantity;
  booking.status = 'CANCELLED';
  return booking;
}

export function publishEvent(store, eventId) {
  assertStore(store);
  const validEventId = assertNonEmptyString(eventId, 'Event id');
  const event = store.events.get(validEventId);

  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${validEventId}" was not found`);
  }

  if (event.tierIds.length === 0) {
    throw new DomainError('INVALID_STATE', 'An event needs at least one ticket tier before publishing');
  }

  event.published = true;
  return event;
}

export function unpublishEvent(store, eventId) {
  assertStore(store);
  const validEventId = assertNonEmptyString(eventId, 'Event id');
  const event = store.events.get(validEventId);

  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${validEventId}" was not found`);
  }

  event.published = false;
  return event;
}

export function listEventSummaries(store, options = {}) {
  assertStore(store);
  assertRecord(options, 'Event list options');
  const { publishedOnly = true } = options;

  if (typeof publishedOnly !== 'boolean') {
    throw new DomainError('VALIDATION', 'publishedOnly must be a boolean');
  }

  const events = [];

  for (const event of store.events.values()) {
    if (publishedOnly && !event.published) {
      continue;
    }

    const tiers = event.tierIds.map((tierId) => {
      const tier = store.tiers.get(tierId);

      if (!tier) {
        throw new DomainError('INVARIANT', `Ticket tier "${tierId}" could not be found`);
      }

      return {
        id: tier.id,
        name: tier.name,
        priceCents: tier.priceCents,
        capacity: tier.capacity,
        sold: tier.sold,
        seatsLeft: tier.seatsLeft
      };
    });

    events.push({
      id: event.id,
      title: event.title,
      city: event.city,
      venue: event.venue,
      date: event.date,
      published: event.published,
      tiers,
      seatsLeft: tiers.reduce((total, tier) => total + tier.seatsLeft, 0)
    });
  }

  return events;
}

export function findBookingByReference(store, reference) {
  assertStore(store);
  const validReference = assertNonEmptyString(reference, 'Booking reference');
  return store.bookingsByReference.get(validReference) ?? null;
}

export function joinWaitlist(store, input) {
  assertStore(store);
  assertRecord(input, 'Waitlist entry');
  const tier = getTier(store, input.tierId);
  const attendeeName = assertNonEmptyString(input.attendeeName, 'Attendee name');
  const { quantity } = input;
  assertTicketQuantity(quantity);

  const entry = {
    id: newId(),
    tierId: tier.id,
    attendeeName,
    quantity
  };
  let queue = store.waitlists.get(tier.id);

  if (!queue) {
    queue = new Queue();
    store.waitlists.set(tier.id, queue);
  }

  queue.enqueue(entry);
  return entry;
}
