import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { startServer } from '../src/server.js';

process.env.JWT_SECRET = 'build-seven-sqlite-tests-secret-key';
process.env.TICKET_SIGNING_SECRET = 'build-nine-sqlite-tests-secret-key';

function waitForPort(server) {
  return new Promise((resolve, reject) => {
    if (server.listening) {
      resolve(server.address().port);
      return;
    }

    server.once('error', reject);
    server.once('listening', () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

test('SQLite-backed API data survives a server restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ticketing-sqlite-'));
  const databasePath = join(directory, 'ticketing.db');
  let server = startServer(0, { databasePath });

  try {
    const port = await waitForPort(server);
    const signupResponse = await fetch(`http://127.0.0.1:${port}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'organizer@example.test',
        password: 'a-secure-test-password',
        role: 'organizer'
      })
    });
    assert.equal(signupResponse.status, 201);
    const { token } = await signupResponse.json();
    const eventResponse = await fetch(`http://127.0.0.1:${port}/api/events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        title: 'Persistent Event',
        city: 'Lagos',
        venue: 'Test Arena',
        date: '2027-06-12'
      })
    });
    const event = await eventResponse.json();
    assert.equal(eventResponse.status, 201);

    const tierResponse = await fetch(`http://127.0.0.1:${port}/api/events/${event.id}/tiers`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name: 'General', capacity: 3, priceCents: 2500 })
    });
    assert.equal(tierResponse.status, 201);
    await close(server);

    server = startServer(0, { databasePath });
    const restartedPort = await waitForPort(server);
    const eventsResponse = await fetch(`http://127.0.0.1:${restartedPort}/api/events`);
    const events = await eventsResponse.json();

    assert.equal(eventsResponse.status, 200);
    assert.equal(events.length, 0);

    const publishResponse = await fetch(
      `http://127.0.0.1:${restartedPort}/api/events/${event.id}/publish`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` }
      }
    );
    assert.equal(publishResponse.status, 200);
    const publishedEvents = await (await fetch(
      `http://127.0.0.1:${restartedPort}/api/events`
    )).json();
    assert.equal(publishedEvents.length, 1);
    assert.equal(publishedEvents[0].id, event.id);
    assert.equal(publishedEvents[0].tiers.length, 1);
  } finally {
    if (server.listening) {
      await close(server);
    }

    rmSync(directory, { recursive: true, force: true });
  }
});

test('SQLite schema enforces foreign keys, uniqueness, and tier capacity', () => {
  const database = openDatabase(':memory:');

  try {
    assert.throws(() => {
      database.prepare(`
        INSERT INTO events (id, title, city, venue, date, organizer_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run('event-no-user', 'Event', 'Lagos', 'Arena', '2027-06-12', 'missing-user');
    }, /FOREIGN KEY constraint failed/);

    database.prepare(
      'INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)'
    ).run('organizer', 'Organizer', '', 'organizer');
    database.prepare(`
      INSERT INTO events (id, title, city, venue, date, organizer_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('event', 'Event', 'Lagos', 'Arena', '2027-06-12', 'organizer');
    database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, capacity, sold, price_cents)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('tier', 'event', 'General', 1, 0, 2500);

    assert.throws(() => {
      database.prepare('UPDATE ticket_tiers SET sold = ? WHERE id = ?').run(2, 'tier');
    }, /CHECK constraint failed/);
    assert.throws(() => {
      database.prepare(`
        INSERT INTO ticket_tiers (id, event_id, name, capacity, sold, price_cents)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run('duplicate-tier', 'event', 'General', 2, 0, 2500);
    }, /UNIQUE constraint failed/);
  } finally {
    database.close();
  }
});
