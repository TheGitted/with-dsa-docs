import { DomainError } from '../domain/errors.js';

function copy(record) {
  return structuredClone(record);
}

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();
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
      bookings.set(booking.id, savedBooking);
      bookingsByReference.set(booking.reference, savedBooking);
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
