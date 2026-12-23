import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'presale', 'pos')), password TEXT NOT NULL
) STRICT;
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE media (hash TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL) STRICT;
CREATE TABLE events (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, date_text TEXT NOT NULL DEFAULT '',
  image TEXT REFERENCES media, description TEXT NOT NULL DEFAULT '', content_warning TEXT NOT NULL DEFAULT '',
  fsk INTEGER, is_live INTEGER NOT NULL DEFAULT 0, location_name TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '', zipcode TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE TABLE ticket_types (
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events ON DELETE CASCADE, name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0), category INTEGER NOT NULL, note TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX ticket_types_event ON ticket_types (event_id);
CREATE TABLE shows (
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events ON DELETE CASCADE, name TEXT NOT NULL,
  date TEXT NOT NULL, entry TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, starts_at INTEGER NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0, plan TEXT, for_sale INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX shows_event ON shows (event_id);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, show_id INTEGER NOT NULL REFERENCES shows,
  status INTEGER NOT NULL, booked_by TEXT NOT NULL, booked_by_user TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL, surname TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', verification TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER, verified_at INTEGER,
  cancelled_at INTEGER, cancelled_by TEXT
) STRICT;
CREATE INDEX orders_show ON orders (show_id, created_at);
CREATE INDEX orders_waiting ON orders (expires_at) WHERE status = 1;
CREATE TABLE tickets (
  id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders ON DELETE CASCADE,
  show_id INTEGER NOT NULL REFERENCES shows, seat TEXT NOT NULL, category INTEGER NOT NULL,
  type_id INTEGER REFERENCES ticket_types ON DELETE SET NULL, type_name TEXT NOT NULL, price INTEGER NOT NULL,
  paid_at INTEGER, paid_by TEXT, cancelled_at INTEGER, fee INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX tickets_order ON tickets (order_id);
CREATE INDEX tickets_type ON tickets (type_id);
-- Die eigentliche Garantie gegen doppelt verkaufte Plätze
CREATE UNIQUE INDEX tickets_seat ON tickets (show_id, seat) WHERE cancelled_at IS NULL;
CREATE TABLE requests (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, show_id INTEGER NOT NULL REFERENCES shows, seat TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL, surname TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'declined')), created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX requests_show ON requests (show_id);
`;

/** Öffnet die Datenbank, legt sie beim ersten Mal an und hält vorbereitete Abfragen vor. */
export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const raw = new DatabaseSync(file);
  if (file !== ':memory:') chmodSync(file, 0o600);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;');
  if (raw.prepare('PRAGMA user_version').get().user_version === 0) {
    raw.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = 1; COMMIT;`);
  }

  const cache = new Map();
  const prepared = (sql) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, (s = raw.prepare(sql)));
    return s;
  };
  return {
    get: (sql, ...args) => prepared(sql).get(...args),
    all: (sql, ...args) => prepared(sql).all(...args),
    run: (sql, ...args) => prepared(sql).run(...args),
    /** Alles oder nichts; BEGIN IMMEDIATE sperrt vor dem ersten Lesen. */
    tx(work) {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = work();
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => raw.close(),
  };
}

/** `UPDATE` nur für freigegebene Spalten; Spaltennamen stammen nie aus der Anfrage. */
export function patch(db, table, id, values, columns) {
  const used = columns.filter((c) => values[c] !== undefined);
  if (!used.length) return;
  db.run(`UPDATE ${table} SET ${used.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...used.map((c) => values[c]), id);
}
