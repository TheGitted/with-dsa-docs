import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import {
  createPendingBooking,
  cancelBooking as cancelBookingRule
} from '../domain/inventory.js';
import { loadDomainStore } from './domainStore.js';
import { requireUserId } from './identity.js';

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

export async function createBooking(repository, userId, input) {
  const attendeeId = requireUserId(userId);
  const store = await loadDomainStore(repository);
  const booking = createPendingBooking(store, {
    tierId: input?.tierId,
    attendeeName: attendeeId,
    quantity: input?.quantity
  });

  booking.userId = attendeeId;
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

export async function listBookingsForUser(repository, userId) {
  const attendeeId = requireUserId(userId);
  return repository.listBookingsByUserId(attendeeId);
}

export async function payForBooking(repository, paymentGateway, userId, reference, options = {}) {
  const attendeeId = requireUserId(userId);
  const booking = await getOwnedBooking(repository, attendeeId, reference);
  assertTransition(stateName(booking.status), 'paid');

  const paymentResult = await paymentGateway.charge({ decline: options.decline ?? false });

  if (paymentResult.status !== 'succeeded') {
    throw new DomainError('PAYMENT_DECLINED', 'The mock payment was declined');
  }

  booking.status = 'PAID';
  await repository.saveBooking(booking);
  return booking;
}

export async function cancelUnpaidBooking(repository, userId, reference) {
  const attendeeId = requireUserId(userId);
  const booking = await getOwnedBooking(repository, attendeeId, reference);
  assertTransition(stateName(booking.status), 'cancelled');

  if (stateName(booking.status) !== 'pending') {
    throw new DomainError('INVALID_TRANSITION', 'Only pending bookings can be cancelled in this build');
  }

  const store = await loadDomainStore(repository);
  const cancelledBooking = cancelBookingRule(store, reference);
  await repository.releaseSeats(cancelledBooking.tierId, cancelledBooking.quantity);
  await repository.saveBooking(cancelledBooking);
  return cancelledBooking;
}
