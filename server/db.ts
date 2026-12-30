import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

/**
 * The server owns this database. Tables are created on startup, so there is
 * nothing to set up besides choosing a path (SHITWISE_DB).
 */
const SCHEMA = `
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    invite_token TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS trip_members (
    trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    PRIMARY KEY (trip_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS trip_members_user_idx ON trip_members (user_id);

  CREATE TABLE IF NOT EXISTS bathrooms (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL,
    UNIQUE (trip_id, position)
  );

  CREATE TABLE IF NOT EXISTS trip_bookings (
    trip_id TEXT NOT NULL,
    bathroom_id TEXT NOT NULL REFERENCES bathrooms (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    booking_date TEXT NOT NULL,
    slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 95),
    PRIMARY KEY (bathroom_id, booking_date, slot),
    FOREIGN KEY (trip_id, user_id) REFERENCES trip_members (trip_id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS trip_bookings_trip_day_user_idx
    ON trip_bookings (trip_id, booking_date, user_id);

  CREATE TABLE IF NOT EXISTS visit_ratings (
    trip_id TEXT NOT NULL,
    bathroom_id TEXT NOT NULL,
    booking_date TEXT NOT NULL,
    slot INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT CHECK (length(comment) <= 500),
    PRIMARY KEY (bathroom_id, booking_date, slot),
    FOREIGN KEY (bathroom_id, booking_date, slot)
      REFERENCES trip_bookings (bathroom_id, booking_date, slot) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bathroom_ratings (
    trip_id TEXT NOT NULL,
    bathroom_id TEXT NOT NULL REFERENCES bathrooms (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT CHECK (length(comment) <= 500),
    PRIMARY KEY (bathroom_id, user_id),
    FOREIGN KEY (trip_id, user_id) REFERENCES trip_members (trip_id, user_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS declined_visit_rating_prompts (
    bathroom_id TEXT NOT NULL,
    booking_date TEXT NOT NULL,
    slot INTEGER NOT NULL,
    PRIMARY KEY (bathroom_id, booking_date, slot),
    FOREIGN KEY (bathroom_id, booking_date, slot)
      REFERENCES trip_bookings (bathroom_id, booking_date, slot) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth_key TEXT NOT NULL,
    booking_reminders INTEGER NOT NULL,
    evening_reminders INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);

  CREATE TABLE IF NOT EXISTS push_deliveries (
    endpoint TEXT NOT NULL REFERENCES push_subscriptions (endpoint) ON DELETE CASCADE,
    event_key TEXT NOT NULL,
    claimed_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    finished INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (endpoint, event_key)
  );

  CREATE TABLE IF NOT EXISTS trip_bills (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    paid_by TEXT NOT NULL,
    split_type TEXT NOT NULL,
    splits TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    receipt_type TEXT,
    receipt_name TEXT,
    FOREIGN KEY (trip_id, paid_by) REFERENCES trip_members (trip_id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS trip_bills_trip_idx ON trip_bills (trip_id, created_at);

  CREATE TABLE IF NOT EXISTS trip_settlements (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (trip_id, from_user) REFERENCES trip_members (trip_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (trip_id, to_user) REFERENCES trip_members (trip_id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS trip_settlements_trip_idx ON trip_settlements (trip_id, created_at);
`;

export type Database = DatabaseSync;

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), {recursive: true});
  }
  let db = new DatabaseSync(path);
  if (path !== ':memory:') {
    try {
      db.exec('PRAGMA journal_mode = WAL');
      db.prepare('SELECT count(*) FROM sqlite_master').get();
    } catch {
      // WAL's shared-memory file is unsupported here (e.g. network or
      // sandboxed filesystems). With an exclusive lock SQLite keeps WAL
      // without it; the server is the only process using the file anyway.
      db.close();
      db = new DatabaseSync(path);
      db.exec('PRAGMA locking_mode = EXCLUSIVE');
      db.exec('PRAGMA journal_mode = WAL');
      console.warn(
        'SQLite shared memory unavailable; holding an exclusive lock on the database.',
      );
    }
  }
  db.exec(SCHEMA);
  upgrade(db);
  return db;
}

/** Adds columns introduced after a database was created. */
function upgrade(db: DatabaseSync) {
  const columns = (table: string) =>
    new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as {name: string}[]).map(
        column => column.name,
      ),
    );
  const bills = columns('trip_bills');
  for (const column of ['receipt_type', 'receipt_name']) {
    if (!bills.has(column)) {
      db.exec(`ALTER TABLE trip_bills ADD COLUMN ${column} TEXT`);
    }
  }
}

/** Runs `work` in a transaction (node:sqlite has no helper for this). */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (failure) {
    db.exec('ROLLBACK');
    throw failure;
  }
}
