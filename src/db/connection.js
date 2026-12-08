import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';

const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../../data/ticketing.db', import.meta.url));
const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));
const SCHEMA = readFileSync(SCHEMA_PATH, 'utf8');

export function openDatabase(path = process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH) {
  if (typeof path !== 'string' || path.trim().length === 0) {
    throw new DomainError('VALIDATION', 'Database path must be a non-empty string');
  }

  const databasePath = path === ':memory:' ? path : resolve(path);

  if (databasePath !== ':memory:') {
    mkdirSync(dirname(databasePath), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec(SCHEMA);
  migrateBuildEight(database);
  migrateBuildNine(database);
  return database;
}

function migrateBuildEight(database) {
  const columns = new Set(
    database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name)
  );

  if (!columns.has('created_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0');
    database.prepare('UPDATE bookings SET created_at = ?').run(Date.now());
  }

  if (!columns.has('refund_cents')) {
    database.exec('ALTER TABLE bookings ADD COLUMN refund_cents INTEGER NOT NULL DEFAULT 0');
  }

  if (!columns.has('cancelled_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN cancelled_at INTEGER');
  }

  if (!columns.has('expired_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN expired_at INTEGER');
  }
}

function migrateBuildNine(database) {
  const columns = new Set(
    database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name)
  );

  if (!columns.has('checked_in_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN checked_in_at INTEGER');
  }
}
