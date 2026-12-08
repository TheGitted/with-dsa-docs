import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { createPendingBooking } from '../domain/inventory.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { systemClock } from '../lib/clock.js';
import { mockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { BOOKING_HOLD_DURATION_MS } from '../lib/timing.js';
import { loadDomainStore } from './domainStore.js';
import { requireUserId } from './identity.js';
import { offerFreedSeats } from './seatService.js';

async function getOwnedBooking(repository, userId, reference) {
  const booking = await repository.findBookingByReference(reference);

  if (!booking) {
    throw new DomainError('NOT_FOUND', `Booking "${reference}" was not found`);
  }

  if (booking.userId !== userId) {
    throw new DomainError('NOT_FOUND', `Booking "${reference}" was not found`);
  }

  return booking;
}

function stateName(status) {
  return typeof status === 'string' ? status.toLowerCase() : '';
}

export async function createBooking(repository, userId, input, { clock = systemClock } = {}) {
  const attendeeId = requireUserId(userId);
  const store = await loadDomainStore(repository);
  const booking = createPendingBooking(store, {
    tierId: input?.tierId,
    attendeeName: attendeeId,
    quantity: input?.quantity
  });

  booking.userId = attendeeId;
  booking.createdAt = clock.now();
  booking.refundCents = 0;
  await repository.reserveSeats(booking.tierId, booking.quantity);

  try {
    await repository.saveBooking(booking);
  } catch (error) {
    try {
      await repository.releaseSeats(booking.tierId, booking.quantity);
    } catch (releaseError) {
      throw new AggregateError(
        [error, releaseError],
        'Booking could not be saved and its seat reservation could not be released'
      );
    }

    throw error;
  }

  return booking;
}

export async function getBookingForUser(repository, userId, reference) {
  const attendeeId = requireUserId(userId);
  return getOwnedBooking(repository, attendeeId, reference);
}

export async function listBookingsForUser(repository, userId, { clock = systemClock } = {}) {
  const attendeeId = requireUserId(userId);
  const [bookings, events] = await Promise.all([
    repository.listBookingsByUserId(attendeeId),
    repository.listEvents()
  ]);
  const eventsById = new Map(events.map((event) => [event.id, event]));
  const now = clock.now();

  return bookings.map((booking) => {
    const event = eventsById.get(booking.eventId);
    const bookingStatus = stateName(booking.status);
    const ticketCode = ['paid', 'checked_in'].includes(bookingStatus)
      ? signTicketToken(booking.reference, { issuedAt: Math.floor(now / 1000) })
      : undefined;
    let refundCents = 0;
    let eventStarted = false;

    if (bookingStatus === 'paid' && event) {
      try {
        refundCents = calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.date,
          now
        });
      } catch (error) {
        if (!(error instanceof DomainError) || error.code !== 'EVENT_STARTED') {
          throw error;
        }

        eventStarted = true;
      }
    }

    return {
      ...booking,
      eventTitle: event?.title ?? 'Event unavailable',
      eventDate: event?.date ?? null,
      refundCents,
      eventStarted,
      ...(ticketCode === undefined ? {} : { ticketCode })
    };
  });
}

export async function payForBooking(
  repository,
  paymentGateway,
  userId,
  reference,
  { clock = systemClock, ...options } = {}
) {
  const attendeeId = requireUserId(userId);
  const booking = await getOwnedBooking(repository, attendeeId, reference);
  const now = clock.now();

  if (booking.expiredAt !== null && booking.expiredAt !== undefined) {
    throw new DomainError('BOOKING_EXPIRED', 'This booking has expired');
  }

  if (
    stateName(booking.status) === 'pending'
    && Number.isSafeInteger(booking.createdAt)
    && booking.createdAt + BOOKING_HOLD_DURATION_MS <= now
  ) {
    const expiredBooking = await repository.compareAndSetBookingStatus(
      booking.reference,
      'PENDING',
      'CANCELLED',
      { cancelledAt: now, expiredAt: now }
    );

    if (expiredBooking) {
      await repository.releaseSeats(booking.tierId, booking.quantity);
      await offerFreedSeats(repository, booking.tierId, { clock });
    }

    throw new DomainError('BOOKING_EXPIRED', 'This booking has expired');
  }

  assertTransition(stateName(booking.status), 'paid');

  const paymentResult = await paymentGateway.charge({ decline: options.decline ?? false });

  if (paymentResult.status !== 'succeeded') {
    throw new DomainError('PAYMENT_DECLINED', 'The mock payment was declined');
  }

  const paidBooking = await repository.compareAndSetBookingStatus(
    booking.reference,
    'PENDING',
    'PAID'
  );

  if (!paidBooking) {
    const latestBooking = await repository.findBookingByReference(reference);

    if (latestBooking?.expiredAt !== null && latestBooking?.expiredAt !== undefined) {
      throw new DomainError('BOOKING_EXPIRED', 'This booking has expired');
    }

    throw new DomainError('INVALID_TRANSITION', 'Booking is no longer pending');
  }

  return paidBooking;
}

export async function cancelBooking(repository, paymentGateway, userId, reference, { clock = systemClock } = {}) {
  const attendeeId = requireUserId(userId);
  const booking = await getOwnedBooking(repository, attendeeId, reference);
  const currentState = stateName(booking.status);
  const now = clock.now();
  let nextStatus;
  let refundCents = 0;

  if (currentState === 'pending') {
    nextStatus = 'CANCELLED';
  } else if (currentState === 'paid') {
    nextStatus = 'REFUNDED';
    const event = await repository.findEventById(booking.eventId);

    if (!event) {
      throw new DomainError('INVARIANT', 'The booking event could not be found');
    }

    refundCents = calculateRefund({
      amountCents: booking.totalCents,
      startsAt: event.date,
      now
    });
  } else {
    assertTransition(currentState, 'cancelled');
  }

  assertTransition(currentState, nextStatus.toLowerCase());
  const cancelledBooking = await repository.compareAndSetBookingStatus(
    booking.reference,
    booking.status,
    nextStatus,
    {
      ...(currentState === 'paid' ? { refundCents } : {}),
      cancelledAt: now
    }
  );

  if (!cancelledBooking) {
    throw new DomainError('INVALID_TRANSITION', 'Booking has already changed state');
  }

  if (currentState === 'paid') {
    const refundResult = await paymentGateway.refund({
      reference: booking.reference,
      amountCents: refundCents
    });

    if (refundResult.status !== 'succeeded') {
      throw new DomainError('REFUND_FAILED', 'The mock payment refund failed');
    }
  }

  await repository.releaseSeats(cancelledBooking.tierId, cancelledBooking.quantity);
  await offerFreedSeats(repository, cancelledBooking.tierId, { clock });
  return cancelledBooking;
}

export async function cancelUnpaidBooking(
  repository,
  userId,
  reference,
  paymentGateway = mockPaymentGateway,
  options = {}
) {
  return cancelBooking(repository, paymentGateway, userId, reference, options);
}
