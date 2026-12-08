import { DomainError } from '../domain/errors.js';
import { createPendingBooking } from '../domain/inventory.js';
import { newId } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';
import { loadDomainStore } from './domainStore.js';
import { offerFreedSeats, WAITLIST_OFFER_DURATION_MS } from './seatService.js';
import { requireUserId } from './identity.js';

function validateJoinInput(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Waitlist details must be an object');
  }

  if (typeof input.tierId !== 'string' || input.tierId.trim().length === 0) {
    throw new DomainError('VALIDATION', 'Tier id must be a non-empty string');
  }

  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 10) {
    throw new DomainError('VALIDATION', 'Waitlist quantity must be an integer from 1 to 10');
  }
}

export async function joinWaitlist(repository, userId, input, { clock = systemClock } = {}) {
  const attendeeId = requireUserId(userId);
  validateJoinInput(input);
  const tier = await repository.findTierById(input.tierId.trim());

  if (!tier) {
    throw new DomainError('NOT_FOUND', `Tier "${input.tierId}" was not found`);
  }

  if (tier.capacity - tier.sold > 0) {
    throw new DomainError('NOT_SOLD_OUT', 'Join the waitlist when this ticket tier is sold out');
  }

  return repository.createWaitlistEntry({
    id: newId(),
    tierId: tier.id,
    userId: attendeeId,
    quantity: input.quantity,
    createdAt: clock.now()
  });
}

export async function listWaitlistOffers(repository, userId) {
  const attendeeId = requireUserId(userId);
  const [entries, tiers, events] = await Promise.all([
    repository.listWaitlistEntriesByUser(attendeeId),
    repository.listTiers(),
    repository.listEvents()
  ]);
  const tiersById = new Map(tiers.map((tier) => [tier.id, tier]));
  const eventsById = new Map(events.map((event) => [event.id, event]));

  return entries
    .filter((entry) => entry.status === 'offered')
    .map((entry) => {
      const tier = tiersById.get(entry.tierId);
      const event = tier ? eventsById.get(tier.eventId) : null;

      return {
        ...entry,
        tierName: tier?.name ?? 'Ticket tier',
        eventTitle: event?.title ?? 'Event unavailable'
      };
    });
}

export async function expireWaitlistOffer(
  repository,
  entry,
  now,
  { clock = systemClock, offerDurationMs = WAITLIST_OFFER_DURATION_MS } = {}
) {
  if (!Number.isSafeInteger(now)) {
    throw new DomainError('VALIDATION', 'Waitlist expiry time must be a safe integer timestamp');
  }

  if (!Number.isSafeInteger(entry.offerExpiresAt) || entry.offerExpiresAt > now) {
    return false;
  }

  const expired = await repository.compareAndSetWaitlistStatus(
    entry.id,
    'offered',
    'expired'
  );

  if (!expired) {
    return false;
  }

  await repository.releaseSeats(entry.tierId, entry.quantity);
  await offerFreedSeats(repository, entry.tierId, { clock, offerDurationMs });
  return true;
}

export async function expireWaitlistOffers(
  repository,
  now,
  { clock = systemClock, offerDurationMs = WAITLIST_OFFER_DURATION_MS } = {}
) {
  if (!Number.isSafeInteger(now)) {
    throw new DomainError('VALIDATION', 'Waitlist expiry time must be a safe integer timestamp');
  }

  const entries = await repository.listWaitlistEntries();
  let expiredCount = 0;

  for (const entry of entries) {
    if (
      entry.status === 'offered'
      && Number.isSafeInteger(entry.offerExpiresAt)
      && entry.offerExpiresAt <= now
    ) {
      const expired = await expireWaitlistOffer(repository, entry, now, {
        clock,
        offerDurationMs
      });

      if (expired) {
        expiredCount += 1;
      }
    }
  }

  return expiredCount;
}

export async function acceptWaitlistOffer(
  repository,
  userId,
  entryId,
  { clock = systemClock } = {}
) {
  const attendeeId = requireUserId(userId);
  const entry = await repository.findWaitlistEntry(entryId);

  if (!entry || entry.userId !== attendeeId) {
    throw new DomainError('NOT_FOUND', 'Waitlist offer was not found');
  }

  if (entry.status === 'expired') {
    throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
  }

  if (entry.status !== 'offered') {
    throw new DomainError('INVALID_STATE', 'This waitlist entry has no active offer');
  }

  const now = clock.now();

  if (entry.offerExpiresAt <= now) {
    await expireWaitlistOffer(repository, entry, now, { clock });
    throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
  }

  const store = await loadDomainStore(repository);
  const booking = createPendingBooking(store, {
    tierId: entry.tierId,
    attendeeName: attendeeId,
    quantity: entry.quantity
  });
  booking.userId = attendeeId;
  booking.createdAt = now;
  booking.refundCents = 0;

  const acceptedBooking = await repository.acceptWaitlistOffer(
    entry.id,
    attendeeId,
    now,
    booking
  );

  if (acceptedBooking) {
    return acceptedBooking;
  }

  const latestEntry = await repository.findWaitlistEntry(entry.id);

  if (latestEntry?.status === 'offered' && latestEntry.offerExpiresAt <= now) {
    await expireWaitlistOffer(repository, latestEntry, now, { clock });
    throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
  }

  throw new DomainError('INVALID_TRANSITION', 'This waitlist offer is no longer available');
}
