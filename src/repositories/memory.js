import { DomainError } from '../domain/errors.js';

function copy(record) {
  return structuredClone(record);
}

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();
  const waitlistEntries = new Map();
  const users = new Map();
  const usersByEmail = new Map();

  function publicUser(user) {
    return user ? { id: user.id, email: user.email, role: user.role } : null;
  }

  function ensureUser(id, name, role) {
    if (typeof id === 'string' && !users.has(id)) {
      users.set(id, {
        id,
        email: '',
        passwordHash: null,
        role,
        name: typeof name === 'string' ? name : ''
      });
    }
  }

  return {
    async saveEvent(event) {
      if (!event || typeof event.id !== 'string') {
        throw new DomainError('VALIDATION', 'A valid event is required');
      }

      const savedEvent = copy(event);
      events.set(event.id, savedEvent);
      ensureUser(event.organizerId, '', 'organizer');
      return copy(savedEvent);
    },

    async findEventById(id) {
      const event = events.get(id);
      return event ? copy(event) : null;
    },

    async listEvents() {
      return [...events.values()].map(copy);
    },

    async listEventsByOrganizerId(organizerId) {
      return [...events.values()]
        .filter((event) => event.organizerId === organizerId)
        .map(copy);
    },

    async saveTier(tier) {
      if (!tier || typeof tier.id !== 'string') {
        throw new DomainError('VALIDATION', 'A valid ticket tier is required');
      }

      const savedTier = copy(tier);
      tiers.set(tier.id, savedTier);
      return copy(savedTier);
    },

    async findTierById(id) {
      const tier = tiers.get(id);
      return tier ? copy(tier) : null;
    },

    async listTiers() {
      return [...tiers.values()].map(copy);
    },

    async reserveSeats(tierId, quantity) {
      if (typeof tierId !== 'string' || tierId.trim().length === 0) {
        throw new DomainError('VALIDATION', 'Tier id must be a non-empty string');
      }

      if (!Number.isSafeInteger(quantity) || quantity < 1) {
        throw new DomainError('VALIDATION', 'Seat quantity must be a positive safe integer');
      }

      const tier = tiers.get(tierId);

      if (!tier) {
        throw new DomainError('NOT_FOUND', `Tier "${tierId}" was not found`);
      }

      if (tier.capacity - tier.sold < quantity) {
        throw new DomainError('SOLD_OUT', `Only ${tier.capacity - tier.sold} ticket(s) remain`);
      }

      const updatedTier = {
        ...tier,
        sold: tier.sold + quantity,
        seatsLeft: tier.capacity - tier.sold - quantity
      };
      tiers.set(tierId, updatedTier);
      return copy(updatedTier);
    },

    async releaseSeats(tierId, quantity) {
      if (typeof tierId !== 'string' || tierId.trim().length === 0) {
        throw new DomainError('VALIDATION', 'Tier id must be a non-empty string');
      }

      if (!Number.isSafeInteger(quantity) || quantity < 1) {
        throw new DomainError('VALIDATION', 'Seat quantity must be a positive safe integer');
      }

      const tier = tiers.get(tierId);

      if (!tier || tier.sold < quantity) {
        throw new DomainError('INVARIANT', 'Reserved seats could not be released safely');
      }

      const updatedTier = {
        ...tier,
        sold: tier.sold - quantity,
        seatsLeft: tier.capacity - tier.sold + quantity
      };
      tiers.set(tierId, updatedTier);
      return copy(updatedTier);
    },

    async saveBooking(booking) {
      if (
        !booking
        || typeof booking.id !== 'string'
        || typeof booking.reference !== 'string'
      ) {
        throw new DomainError('VALIDATION', 'A valid booking is required');
      }

      const existingById = bookings.get(booking.id);
      const existingByReference = bookingsByReference.get(booking.reference);

      if (
        (existingById && existingById.reference !== booking.reference)
        || (existingByReference && existingByReference.id !== booking.id)
      ) {
        throw new DomainError('CONFLICT', 'Booking id and reference must be unique');
      }

      const savedBooking = copy(booking);
      savedBooking.createdAt ??= Date.now();
      savedBooking.refundCents ??= 0;
      savedBooking.cancelledAt ??= null;
      savedBooking.expiredAt ??= null;
      savedBooking.checkedInAt ??= null;
      bookings.set(booking.id, savedBooking);
      bookingsByReference.set(booking.reference, savedBooking);
      return copy(savedBooking);
    },

    async compareAndSetBookingStatus(reference, expectedStatus, nextStatus, changes = {}) {
      const booking = bookingsByReference.get(reference);

      if (!booking || booking.status !== expectedStatus) {
        return null;
      }

      booking.status = nextStatus;

      if (changes.refundCents !== undefined) {
        booking.refundCents = changes.refundCents;
      }

      if (changes.cancelledAt !== undefined) {
        booking.cancelledAt = changes.cancelledAt;
      }

      if (changes.expiredAt !== undefined) {
        booking.expiredAt = changes.expiredAt;
      }

      return copy(booking);
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const booking = bookingsByReference.get(reference);

      if (!booking) {
        return { changed: false, booking: null };
      }

      const changed = booking.eventId === eventId && booking.status === 'PAID';

      if (changed) {
        booking.status = 'CHECKED_IN';
        booking.checkedInAt = checkedInAt;
      }

      return { changed, booking: copy(booking) };
    },

    async acceptWaitlistOffer(entryId, userId, now, booking) {
      const entry = waitlistEntries.get(entryId);

      if (
        !entry
        || entry.userId !== userId
        || entry.status !== 'offered'
        || entry.offerExpiresAt <= now
      ) {
        return null;
      }

      entry.status = 'accepted';
      const savedBooking = copy(booking);
      savedBooking.refundCents ??= 0;
      savedBooking.checkedInAt ??= null;
      bookings.set(savedBooking.id, savedBooking);
      bookingsByReference.set(savedBooking.reference, savedBooking);
      return copy(savedBooking);
    },

    async findBookingByReference(reference) {
      const booking = bookingsByReference.get(reference);
      return booking ? copy(booking) : null;
    },

    async listBookings() {
      return [...bookings.values()].map(copy);
    },

    async listBookingsByUserId(userId) {
      return [...bookings.values()]
        .filter((booking) => booking.userId === userId)
        .map(copy);
    },

    async createWaitlistEntry(entry) {
      if (
        !entry
        || typeof entry.id !== 'string'
        || typeof entry.tierId !== 'string'
        || typeof entry.userId !== 'string'
        || !Number.isInteger(entry.quantity)
        || entry.quantity < 1
        || entry.quantity > 10
        || !Number.isSafeInteger(entry.createdAt)
      ) {
        throw new DomainError('VALIDATION', 'A valid waitlist entry is required');
      }

      const duplicate = [...waitlistEntries.values()].some((candidate) => (
        candidate.tierId === entry.tierId
        && candidate.userId === entry.userId
        && ['waiting', 'offered'].includes(candidate.status)
      ));

      if (duplicate) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
      }

      const savedEntry = {
        ...copy(entry),
        status: 'waiting',
        offeredAt: null,
        offerExpiresAt: null
      };
      waitlistEntries.set(savedEntry.id, savedEntry);
      return copy(savedEntry);
    },

    async findWaitlistEntry(entryId) {
      const entry = waitlistEntries.get(entryId);
      return entry ? copy(entry) : null;
    },

    async listWaitlistEntries() {
      return [...waitlistEntries.values()]
        .sort((left, right) => left.createdAt - right.createdAt)
        .map(copy);
    },

    async listWaitlistEntriesByTier(tierId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.tierId === tierId)
        .sort((left, right) => left.createdAt - right.createdAt)
        .map(copy);
    },

    async listWaitlistEntriesByUser(userId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.userId === userId)
        .sort((left, right) => left.createdAt - right.createdAt)
        .map(copy);
    },

    async compareAndSetWaitlistStatus(entryId, expectedStatus, nextStatus, changes = {}) {
      const entry = waitlistEntries.get(entryId);

      if (!entry || entry.status !== expectedStatus) {
        return null;
      }

      entry.status = nextStatus;

      if (changes.offeredAt !== undefined) {
        entry.offeredAt = changes.offeredAt;
      }

      if (changes.offerExpiresAt !== undefined) {
        entry.offerExpiresAt = changes.offerExpiresAt;
      }

      return copy(entry);
    },

    async claimWaitlistOffer(entryId, offeredAt, offerExpiresAt) {
      const entry = waitlistEntries.get(entryId);
      const tier = entry ? tiers.get(entry.tierId) : null;

      if (
        !entry
        || entry.status !== 'waiting'
        || !tier
        || tier.capacity - tier.sold < entry.quantity
      ) {
        return null;
      }

      entry.status = 'offered';
      entry.offeredAt = offeredAt;
      entry.offerExpiresAt = offerExpiresAt;
      tier.sold += entry.quantity;
      tier.seatsLeft = tier.capacity - tier.sold;
      return copy(entry);
    },

    async createUser(user) {
      if (
        !user
        || typeof user.id !== 'string'
        || typeof user.email !== 'string'
        || typeof user.passwordHash !== 'string'
        || !['attendee', 'organizer', 'staff'].includes(user.role)
      ) {
        throw new DomainError('VALIDATION', 'A valid account is required');
      }

      const email = user.email.toLowerCase();

      if (usersByEmail.has(email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with that email already exists');
      }

      if (users.has(user.id)) {
        throw new DomainError('CONFLICT', 'User id must be unique');
      }

      const savedUser = {
        id: user.id,
        email,
        passwordHash: user.passwordHash,
        role: user.role,
        name: ''
      };
      users.set(savedUser.id, savedUser);
      usersByEmail.set(email, savedUser.id);
      return publicUser(savedUser);
    },

    async findUserByEmail(email) {
      const userId = usersByEmail.get(email.toLowerCase());
      const user = userId ? users.get(userId) : null;
      return user ? copy({
        id: user.id,
        email: user.email,
        passwordHash: user.passwordHash,
        role: user.role
      }) : null;
    },

    async findUserById(userId) {
      return publicUser(users.get(userId));
    }
  };
}
