import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import {
  BOOKING_HOLD_DURATION_MS,
  WAITLIST_OFFER_DURATION_MS
} from '../lib/timing.js';
import { offerFreedSeats } from '../services/seatService.js';
import { expireWaitlistOffers } from '../services/waitlistService.js';

function assertDuration(duration, label) {
  if (!Number.isSafeInteger(duration) || duration < 1) {
    throw new DomainError('VALIDATION', `${label} must be a positive safe integer`);
  }
}

export async function runMaintenance(
  repository,
  {
    clock = systemClock,
    bookingHoldDurationMs = BOOKING_HOLD_DURATION_MS,
    offerDurationMs = WAITLIST_OFFER_DURATION_MS
  } = {}
) {
  assertDuration(bookingHoldDurationMs, 'Booking hold duration');
  assertDuration(offerDurationMs, 'Waitlist offer duration');
  const now = clock.now();
  const bookings = await repository.listBookings();
  const expiredBookings = [];

  for (const booking of bookings) {
    if (
      booking.status !== 'PENDING'
      || !Number.isSafeInteger(booking.createdAt)
      || booking.createdAt + bookingHoldDurationMs > now
    ) {
      continue;
    }

    const expiredBooking = await repository.compareAndSetBookingStatus(
      booking.reference,
      'PENDING',
      'CANCELLED',
      { cancelledAt: now, expiredAt: now }
    );

    if (!expiredBooking) {
      continue;
    }

    await repository.releaseSeats(expiredBooking.tierId, expiredBooking.quantity);
    expiredBookings.push(expiredBooking);
    await offerFreedSeats(repository, expiredBooking.tierId, {
      clock,
      offerDurationMs
    });
  }

  const expiredOffers = await expireWaitlistOffers(repository, now, {
    clock,
    offerDurationMs
  });
  const tiers = await repository.listTiers();

  for (const tier of tiers) {
    await offerFreedSeats(repository, tier.id, { clock, offerDurationMs });
  }

  return { expiredBookings, expiredOffers };
}
