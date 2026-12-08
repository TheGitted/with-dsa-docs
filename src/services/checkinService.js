import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

function assertEventId(eventId) {
  if (typeof eventId !== 'string' || eventId.trim().length === 0) {
    throw new DomainError('VALIDATION', 'Event id must be a non-empty string');
  }

  return eventId.trim();
}

export async function checkInBooking(repository, input, { clock = systemClock } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Check-in details must be an object');
  }

  const { code, eventId } = input;
  const selectedEventId = assertEventId(eventId);
  const now = clock.now();
  const ticket = verifyTicketToken(code, { now: Math.floor(now / 1000) });
  assertTransition('paid', 'checked_in');

  const result = await repository.checkInBooking(
    ticket.reference,
    selectedEventId,
    now
  );

  if (result.changed) {
    return {
      reference: result.booking.reference,
      status: 'CHECKED_IN',
      checkedInAt: result.booking.checkedInAt
    };
  }

  if (!result.booking || result.booking.eventId !== selectedEventId) {
    throw new DomainError('INVALID', 'Ticket code is invalid or not valid for this event');
  }

  if (result.booking?.status === 'CHECKED_IN') {
    const firstUsedAt = Number.isSafeInteger(result.booking.checkedInAt)
      ? new Date(result.booking.checkedInAt).toISOString()
      : 'an unknown time';
    throw new DomainError(
      'DUPLICATE_SCAN',
      `This ticket was first used at ${firstUsedAt}`
    );
  }

  throw new DomainError('INVALID', 'Ticket code is invalid or not valid for this event');
}
