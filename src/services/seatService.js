import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { WAITLIST_OFFER_DURATION_MS } from '../lib/timing.js';

export { WAITLIST_OFFER_DURATION_MS } from '../lib/timing.js';

function assertOfferDuration(duration) {
  if (!Number.isSafeInteger(duration) || duration < 1) {
    throw new DomainError('VALIDATION', 'Waitlist offer duration must be a positive safe integer');
  }
}

export async function offerFreedSeats(
  repository,
  tierId,
  { clock = systemClock, offerDurationMs = WAITLIST_OFFER_DURATION_MS } = {}
) {
  assertOfferDuration(offerDurationMs);
  const offers = [];

  while (true) {
    const tier = await repository.findTierById(tierId);

    if (!tier) {
      throw new DomainError('NOT_FOUND', `Tier "${tierId}" was not found`);
    }

    const availableSeats = tier.capacity - tier.sold;

    if (availableSeats < 1) {
      return offers;
    }

    const queue = await repository.listWaitlistEntriesByTier(tierId);
    const nextEntry = queue.find((entry) => entry.status === 'waiting');

    if (!nextEntry || nextEntry.quantity > availableSeats) {
      return offers;
    }

    const offeredAt = clock.now();
    const offerExpiresAt = offeredAt + offerDurationMs;

    if (!Number.isSafeInteger(offerExpiresAt)) {
      throw new DomainError('VALIDATION', 'Waitlist offer expiry is outside the safe timestamp range');
    }

    const offer = await repository.claimWaitlistOffer(
      nextEntry.id,
      offeredAt,
      offerExpiresAt
    );

    if (offer) {
      offers.push(offer);
      continue;
    }

    const [currentEntry, currentTier] = await Promise.all([
      repository.findWaitlistEntry(nextEntry.id),
      repository.findTierById(tierId)
    ]);

    if (
      currentEntry?.status === 'waiting'
      && currentTier
      && currentTier.capacity - currentTier.sold >= currentEntry.quantity
    ) {
      throw new DomainError('INVARIANT', 'An eligible waitlist entry could not reserve its seats');
    }
  }
}
