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
    status: row.status,
    createdAt: row.created_at,
    refundCents: row.refund_cents,
    cancelledAt: row.cancelled_at,
    expiredAt: row.expired_at,
    checkedInAt: row.checked_in_at
  };
}

function waitlistEntryFromRow(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    offeredAt: row.offered_at,
    offerExpiresAt: row.offer_expires_at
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
    'SELECT id, reference, event_id, tier_id, user_id, attendee_name, quantity, total_cents, status, created_at, refund_cents, cancelled_at, expired_at, checked_in_at FROM bookings WHERE reference = ?'
  );
  const selectBookings = database.prepare(
    'SELECT id, reference, event_id, tier_id, user_id, attendee_name, quantity, total_cents, status, created_at, refund_cents, cancelled_at, expired_at, checked_in_at FROM bookings'
  );
  const selectBookingsByUserId = database.prepare(
    'SELECT id, reference, event_id, tier_id, user_id, attendee_name, quantity, total_cents, status, created_at, refund_cents, cancelled_at, expired_at, checked_in_at FROM bookings WHERE user_id = ?'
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
  const selectWaitlistEntry = database.prepare(`
    SELECT id, tier_id, user_id, quantity, status, created_at, offered_at, offer_expires_at
    FROM waitlist_entries
    WHERE id = ?
  `);
  const selectWaitlistEntries = database.prepare(`
    SELECT id, tier_id, user_id, quantity, status, created_at, offered_at, offer_expires_at
    FROM waitlist_entries
    ORDER BY created_at, rowid
  `);
  const selectWaitlistEntriesByTier = database.prepare(`
    SELECT id, tier_id, user_id, quantity, status, created_at, offered_at, offer_expires_at
    FROM waitlist_entries
    WHERE tier_id = ?
    ORDER BY created_at, rowid
  `);
  const selectWaitlistEntriesByUser = database.prepare(`
    SELECT id, tier_id, user_id, quantity, status, created_at, offered_at, offer_expires_at
    FROM waitlist_entries
    WHERE user_id = ?
    ORDER BY created_at, rowid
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
          quantity, total_cents, status, created_at, refund_cents, cancelled_at, expired_at, checked_in_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          reference = excluded.reference,
          event_id = excluded.event_id,
          tier_id = excluded.tier_id,
          user_id = excluded.user_id,
          attendee_name = excluded.attendee_name,
          quantity = excluded.quantity,
          total_cents = excluded.total_cents,
          status = excluded.status,
          created_at = excluded.created_at,
          refund_cents = excluded.refund_cents,
          cancelled_at = excluded.cancelled_at,
          expired_at = excluded.expired_at,
          checked_in_at = excluded.checked_in_at
      `).run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        userId,
        booking.attendeeName,
        booking.quantity,
        booking.totalCents,
        booking.status,
        booking.createdAt ?? Date.now(),
        booking.refundCents ?? 0,
        booking.cancelledAt ?? null,
        booking.expiredAt ?? null,
        booking.checkedInAt ?? null
      );

      return bookingFromRow(selectBooking.get(booking.reference));
    },

    async compareAndSetBookingStatus(reference, expectedStatus, nextStatus, changes = {}) {
      const result = database.prepare(`
        UPDATE bookings
        SET status = ?,
            refund_cents = COALESCE(?, refund_cents),
            cancelled_at = COALESCE(?, cancelled_at),
            expired_at = COALESCE(?, expired_at)
        WHERE reference = ? AND status = ?
      `).run(
        nextStatus,
        changes.refundCents ?? null,
        changes.cancelledAt ?? null,
        changes.expiredAt ?? null,
        reference,
        expectedStatus
      );

      return result.changes === 1
        ? bookingFromRow(selectBooking.get(reference))
        : null;
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const result = database.prepare(`
        UPDATE bookings
        SET status = 'CHECKED_IN', checked_in_at = ?
        WHERE reference = ? AND event_id = ? AND status = 'PAID'
      `).run(checkedInAt, reference, eventId);

      return {
        changed: result.changes === 1,
        booking: bookingFromRow(selectBooking.get(reference))
      };
    },

    async acceptWaitlistOffer(entryId, userId, now, booking) {
      database.exec('BEGIN IMMEDIATE');

      try {
        const result = database.prepare(`
          UPDATE waitlist_entries
          SET status = 'accepted'
          WHERE id = ?
            AND user_id = ?
            AND status = 'offered'
            AND offer_expires_at > ?
        `).run(entryId, userId, now);

        if (result.changes !== 1) {
          database.exec('COMMIT');
          return null;
        }

        database.prepare(`
          INSERT INTO bookings (
            id, reference, event_id, tier_id, user_id, attendee_name,
            quantity, total_cents, status, created_at, refund_cents
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          booking.id,
          booking.reference,
          booking.eventId,
          booking.tierId,
          booking.userId,
          booking.attendeeName,
          booking.quantity,
          booking.totalCents,
          booking.status,
          booking.createdAt,
          booking.refundCents ?? 0
        );
        database.exec('COMMIT');
        return bookingFromRow(selectBooking.get(booking.reference));
      } catch (error) {
        try {
          database.exec('ROLLBACK');
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            'Waitlist acceptance failed and its transaction could not be rolled back'
          );
        }

        throw error;
      }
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

      ensureUser(entry.userId, '', 'attendee');

      try {
        database.prepare(`
          INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, status, created_at)
          VALUES (?, ?, ?, ?, 'waiting', ?)
        `).run(entry.id, entry.tierId, entry.userId, entry.quantity, entry.createdAt);
      } catch (error) {
        if (error.message.includes('waitlist_entries.tier_id')) {
          throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
        }

        throw error;
      }

      return waitlistEntryFromRow(selectWaitlistEntry.get(entry.id));
    },

    async findWaitlistEntry(entryId) {
      return waitlistEntryFromRow(selectWaitlistEntry.get(entryId));
    },

    async listWaitlistEntries() {
      return selectWaitlistEntries.all().map(waitlistEntryFromRow);
    },

    async listWaitlistEntriesByTier(tierId) {
      return selectWaitlistEntriesByTier.all(tierId).map(waitlistEntryFromRow);
    },

    async listWaitlistEntriesByUser(userId) {
      return selectWaitlistEntriesByUser.all(userId).map(waitlistEntryFromRow);
    },

    async compareAndSetWaitlistStatus(entryId, expectedStatus, nextStatus, changes = {}) {
      const result = database.prepare(`
        UPDATE waitlist_entries
        SET status = ?,
            offered_at = COALESCE(?, offered_at),
            offer_expires_at = COALESCE(?, offer_expires_at)
        WHERE id = ? AND status = ?
      `).run(
        nextStatus,
        changes.offeredAt ?? null,
        changes.offerExpiresAt ?? null,
        entryId,
        expectedStatus
      );

      return result.changes === 1
        ? waitlistEntryFromRow(selectWaitlistEntry.get(entryId))
        : null;
    },

    async claimWaitlistOffer(entryId, offeredAt, offerExpiresAt) {
      database.exec('BEGIN IMMEDIATE');

      try {
        const entry = waitlistEntryFromRow(selectWaitlistEntry.get(entryId));

        if (!entry || entry.status !== 'waiting') {
          database.exec('COMMIT');
          return null;
        }

        const claimed = database.prepare(`
          UPDATE waitlist_entries
          SET status = 'offered', offered_at = ?, offer_expires_at = ?
          WHERE id = ? AND status = 'waiting'
        `).run(offeredAt, offerExpiresAt, entryId);

        if (claimed.changes !== 1) {
          database.exec('COMMIT');
          return null;
        }

        const reserved = database.prepare(`
          UPDATE ticket_tiers
          SET sold = sold + ?
          WHERE id = ? AND sold + ? <= capacity
        `).run(entry.quantity, entry.tierId, entry.quantity);

        if (reserved.changes !== 1) {
          database.exec('ROLLBACK');
          return null;
        }

        database.exec('COMMIT');
        return waitlistEntryFromRow(selectWaitlistEntry.get(entryId));
      } catch (error) {
        try {
          database.exec('ROLLBACK');
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            'Waitlist offer failed and its transaction could not be rolled back'
          );
        }

        throw error;
      }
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
