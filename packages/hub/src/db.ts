import { DatabaseSync } from "node:sqlite";

/**
 * Each entry runs once, in order. Never edit one that has shipped: add another.
 *
 * `node:sqlite` is part of Node, so there's nothing to compile on Windows. Its
 * calls block, which is fine here: one person, small rows.
 */
const MIGRATIONS = [
  `
  CREATE TABLE settings (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    device TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE todos (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    text TEXT NOT NULL,
    list TEXT NOT NULL CHECK (list IN ('today', 'later')),
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    done_at TEXT,
    deleted_at TEXT
  ) STRICT;

  CREATE TABLE history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    who TEXT NOT NULL,
    what TEXT NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE computers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    key_hash TEXT NOT NULL UNIQUE,
    last_seen_at TEXT,
    problem TEXT,
    projects TEXT NOT NULL DEFAULT '[]',
    last_report TEXT
  ) STRICT;

  -- A copy of what each companion last said. Safe to lose.
  CREATE TABLE threads (
    id TEXT PRIMARY KEY,
    computer_id TEXT NOT NULL REFERENCES computers (id) ON DELETE CASCADE,
    project TEXT NOT NULL,
    title TEXT NOT NULL,
    link TEXT,
    agent TEXT NOT NULL,
    status TEXT NOT NULL,
    last_message TEXT,
    can_reply INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE drafts (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    project TEXT NOT NULL,
    text TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE jobs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    project TEXT NOT NULL,
    computer_id TEXT NOT NULL REFERENCES computers (id) ON DELETE CASCADE,
    thread_id TEXT,
    payload TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('queued', 'sent', 'done', 'failed')),
    problem TEXT,
    created_at TEXT NOT NULL,
    finished_at TEXT
  ) STRICT;
  CREATE INDEX jobs_open ON jobs (computer_id, seq) WHERE state IN ('queued', 'sent');
  `,
  `
  CREATE TABLE vms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    address TEXT NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE suggestions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    text TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (source, text)
  ) STRICT;
  `,
  // The TV's on/off switch went, as the arrangement can do the same. Where it was
  // off, news takes the places of the to-dos and agents, so they don't come back.
  `
  INSERT INTO settings (name, value)
    SELECT 'tv_layout', '["weather","ai","scores","today","agents","stocks","bets"]'
    FROM settings WHERE name = 'tv_cards_enabled' AND value = 'off'
    ON CONFLICT (name) DO NOTHING;
  UPDATE settings SET value = replace(replace(value,
      '"today"', iif(instr(value, '"news"') > 0, '""', '"news"')),
      '"agents"', iif(instr(value, '"tech"') > 0, '""', '"tech"'))
    WHERE name = 'tv_layout' AND EXISTS
      (SELECT 1 FROM settings WHERE name = 'tv_cards_enabled' AND value = 'off');
  DELETE FROM settings WHERE name = 'tv_cards_enabled';
  `,
];

export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const row = db.prepare("PRAGMA user_version").get();
  const version = Number(row?.["user_version"] ?? 0);
  if (version > MIGRATIONS.length) {
    db.close();
    throw new Error(
      "This data was saved by a newer version of Apollo. Update Apollo, or restore an older copy from the backups folder.",
    );
  }
  for (let v = version; v < MIGRATIONS.length; v++) {
    inTransaction(db, () => {
      db.exec(MIGRATIONS[v] ?? "");
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return db;
}

export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
