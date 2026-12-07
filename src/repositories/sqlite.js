import { DomainError } from '../domain/errors.js';
import { openDatabase } from '../db/connection.js';

function assertId(id, label) {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new DomainError('VALIDATION', `${label} must be a non-empty string`);
  }
}

function assertQuantity(quantity) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new DomainError('VALIDATION', 'Seat quantity must be a positive safe integer');
  }
}

function tierFromRow(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    capacity: row.capacity,
    sold: row.sold,
    seatsLeft: row.capacity - row.sold,
    priceCents: row.price_cents
  };
}

function eventFromRow(row, tiers) {
  return {
    id: row.id,
    title: row.title,
    name: row.title,
    city: row.city,
    venue: row.venue,
    date: row.date,
    organizerId: row.organizer_id,
    tierIds: tiers.filter((tier) => tier.eventId === row.id).map((tier) => tier.id),
    published: row.published === 1
  };
}

function bookingFromRow(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    attendeeName: row.attendee_name,
    quantity: row.quantity,
    totalCents: row.total_cents,
    status: row.status
  };
}

function userFromRow(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    role: row.role
  };
}

export function createSqliteRepository(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new DomainError('VALIDATION', 'SQLite repository options must be an object');
  }

  const database = options.database ?? openDatabase(options.path);
  const selectEvent = database.prepare(
    'SELECT id, title, city, venue, date, organizer_id, published FROM events WHERE id = ?'
  );
  const selectEvents = database.prepare(
    'SELECT id, title, city, venue, date, organizer_id, published FROM events'
  );
  const selectTier = database.prepare(
    'SELECT id, event_id, name, capacity, sold, price_cents FROM ticket_tiers WHERE id = ?'
  );
  const selectTiers = database.prepare(
    'SELECT id, event_id, name, capacity, sold, price_cents FROM ticket_tiers'
  );
  const selectBooking = database.prepare(
    'SELECT id, reference, event_id, tier_id, user_id, attendee_name, quantity, total_cents, status FROM bookings WHERE reference = ?'
  );
  const selectBookings = database.prepare(
    'SELECT id, reference, event_id, tier_id, user_id, attendee_name, quantity, total_cents, status FROM bookings'
  );
  const selectBookingsByUserId = database.prepare(
    'SELECT id, reference, event_id, tier_id, user_id, attendee_name, quantity, total_cents, status FROM bookings WHERE user_id = ?'
  );
  const selectEventsByOrganizerId = database.prepare(
    'SELECT id, title, city, venue, date, organizer_id, published FROM events WHERE organizer_id = ?'
  );
  const selectUserByEmail = database.prepare(`
    SELECT users.id, auth_credentials.email, users.role, auth_credentials.password_hash
    FROM auth_credentials
    JOIN users ON users.id = auth_credentials.user_id
    WHERE auth_credentials.email = ?
  `);
  const selectUserById = database.prepare(`
    SELECT users.id, auth_credentials.email, users.role
    FROM users
    JOIN auth_credentials ON auth_credentials.user_id = users.id
    WHERE users.id = ?
  `);

  function ensureUser(id, name, role) {
    assertId(id, 'User id');
    database.prepare(
      'INSERT OR IGNORE INTO users (id, name, email, role) VALUES (?, ?, ?, ?)'
    ).run(id, typeof name === 'string' ? name : '', '', role);
  }

  function allTiers() {
    return selectTiers.all().map(tierFromRow);
  }

  return {
    async saveEvent(event) {
      if (!event || typeof event !== 'object' || typeof event.id !== 'string') {
        throw new DomainError('VALIDATION', 'A valid event is required');
      }

      const title = event.title ?? event.name;
      assertId(event.organizerId, 'Organizer id');
      ensureUser(event.organizerId, '', 'organizer');
      database.prepare(`
        INSERT INTO events (id, title, city, venue, date, organizer_id, published)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          city = excluded.city,
          venue = excluded.venue,
          date = excluded.date,
          organizer_id = excluded.organizer_id,
          published = excluded.published
      `).run(
        event.id,
        title,
        event.city,
        event.venue,
        event.date,
        event.organizerId,
        event.published ? 1 : 0
      );

      return eventFromRow(selectEvent.get(event.id), allTiers());
    },

    async findEventById(id) {
      const row = selectEvent.get(id);
      return row ? eventFromRow(row, allTiers()) : null;
    },

    async listEvents() {
      const tiers = allTiers();
      return selectEvents.all().map((row) => eventFromRow(row, tiers));
    },

    async listEventsByOrganizerId(organizerId) {
      const tiers = allTiers();
      return selectEventsByOrganizerId.all(organizerId)
        .map((row) => eventFromRow(row, tiers));
    },

    async saveTier(tier) {
      if (!tier || typeof tier !== 'object' || typeof tier.id !== 'string') {
        throw new DomainError('VALIDATION', 'A valid ticket tier is required');
      }

      database.prepare(`
        INSERT INTO ticket_tiers (id, event_id, name, capacity, sold, price_cents)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          event_id = excluded.event_id,
          name = excluded.name,
          capacity = excluded.capacity,
          sold = excluded.sold,
          price_cents = excluded.price_cents
      `).run(
        tier.id,
        tier.eventId,
        tier.name,
        tier.capacity,
        tier.sold,
        tier.priceCents
      );

      return tierFromRow(selectTier.get(tier.id));
    },

    async findTierById(id) {
      return tierFromRow(selectTier.get(id));
    },

    async listTiers() {
      return allTiers();
    },

    async reserveSeats(tierId, quantity) {
      assertId(tierId, 'Tier id');
      assertQuantity(quantity);

      const result = database.prepare(
        'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity'
      ).run(quantity, tierId, quantity);

      if (result.changes !== 1) {
        throw new DomainError('SOLD_OUT', 'There are not enough seats remaining');
      }

      return tierFromRow(selectTier.get(tierId));
    },

    async releaseSeats(tierId, quantity) {
      assertId(tierId, 'Tier id');
      assertQuantity(quantity);

      const result = database.prepare(
        'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?'
      ).run(quantity, tierId, quantity);

      if (result.changes !== 1) {
        throw new DomainError('INVARIANT', 'Reserved seats could not be released safely');
      }

      return tierFromRow(selectTier.get(tierId));
    },

    async saveBooking(booking) {
      if (
        !booking
        || typeof booking !== 'object'
        || typeof booking.id !== 'string'
        || typeof booking.reference !== 'string'
      ) {
        throw new DomainError('VALIDATION', 'A valid booking is required');
      }

      const userId = booking.userId ?? booking.attendeeName;
      ensureUser(userId, booking.attendeeName, 'attendee');
      database.prepare(`
        INSERT INTO bookings (
          id, reference, event_id, tier_id, user_id, attendee_name,
          quantity, total_cents, status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          reference = excluded.reference,
          event_id = excluded.event_id,
          tier_id = excluded.tier_id,
          user_id = excluded.user_id,
          attendee_name = excluded.attendee_name,
          quantity = excluded.quantity,
          total_cents = excluded.total_cents,
          status = excluded.status
      `).run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        userId,
        booking.attendeeName,
        booking.quantity,
        booking.totalCents,
        booking.status
      );

      return bookingFromRow(selectBooking.get(booking.reference));
    },

    async findBookingByReference(reference) {
      return bookingFromRow(selectBooking.get(reference));
    },

    async listBookings() {
      return selectBookings.all().map(bookingFromRow);
    },

    async listBookingsByUserId(userId) {
      return selectBookingsByUserId.all(userId).map(bookingFromRow);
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

      database.exec('BEGIN IMMEDIATE');

      try {
        database.prepare(
          'INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)'
        ).run(user.id, '', user.email, user.role);
        database.prepare(
          'INSERT INTO auth_credentials (user_id, email, password_hash) VALUES (?, ?, ?)'
        ).run(user.id, user.email, user.passwordHash);
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');

        if (error.message.includes('auth_credentials.email')) {
          throw new DomainError('EMAIL_TAKEN', 'An account with that email already exists');
        }

        throw error;
      }

      return userFromRow(selectUserById.get(user.id));
    },

    async findUserByEmail(email) {
      const row = selectUserByEmail.get(email);

      if (!row) {
        return null;
      }

      return {
        id: row.id,
        email: row.email,
        role: row.role,
        passwordHash: row.password_hash
      };
    },

    async findUserById(userId) {
      return userFromRow(selectUserById.get(userId));
    },

    close() {
      database.close();
    }
  };
}
