import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { logError } from '@/utils/log';

/**
 * The offline library: the subscribed creators' posts (list metadata, then each post's details,
 * caption text and comments), plus a full-text index for local search. One SQLite file in the
 * app's database directory; signing out or turning offline support off deletes it.
 */
const OFFLINE_DB_NAME = 'offline-library.db';

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY NOT NULL,
  creator_id TEXT NOT NULL,
  channel_id TEXT,
  release_date TEXT,
  json TEXT NOT NULL,
  detail_json TEXT,
  details_synced INTEGER NOT NULL DEFAULT 0,
  comments_synced INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS posts_by_creator ON posts (creator_id, release_date);
CREATE INDEX IF NOT EXISTS posts_by_release ON posts (release_date);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY NOT NULL,
  post_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_by_post ON comments (post_id, position);
CREATE TABLE IF NOT EXISTS creators (
  id TEXT PRIMARY KEY NOT NULL,
  position INTEGER NOT NULL,
  json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS creator_sync (
  creator_id TEXT PRIMARY KEY NOT NULL,
  backfill_offset INTEGER NOT NULL,
  backfill_done INTEGER NOT NULL
);
-- One row per post, sharing the post's rowid.
CREATE VIRTUAL TABLE IF NOT EXISTS post_search USING fts5 (
  title,
  body,
  tags,
  names,
  captions,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

let opening: Promise<SQLiteDatabase> | undefined;
let writes: Promise<unknown> = Promise.resolve();
/** The deletion in progress: opening waits for it, so a read can't hold the file open meanwhile. */
let deleting: Promise<void> = Promise.resolve();

/**
 * Runs `task` in a transaction once every earlier write has finished. expo-sqlite's transactions
 * aren't exclusive (other async calls on the connection can interleave, and a second
 * `withTransactionAsync` while one is open fails), and the list sync, the video page and the wizard
 * all write, so every write goes through here. Never call `writeTransaction` from inside `task`.
 */
export function writeTransaction(db: SQLiteDatabase, task: () => Promise<void>): Promise<void> {
  const run = writes.then(() => db.withTransactionAsync(task));
  writes = run.catch(() => undefined);
  return run;
}

async function openAndMigrate(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync(OFFLINE_DB_NAME);
  await db.execAsync(SCHEMA);
  return db;
}

/** The library database (opened and migrated once per app run). */
export function offlineDb(): Promise<SQLiteDatabase> {
  opening ??= deleting.then(openAndMigrate).catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

async function closeAndDelete(pending: Promise<SQLiteDatabase> | undefined): Promise<void> {
  try {
    if (pending !== undefined) {
      const db = await pending;
      await db.closeAsync();
    }
    await deleteDatabaseAsync(OFFLINE_DB_NAME);
  } catch (error) {
    logError('[Offline] Could not delete the offline library', error);
  }
}

/**
 * Closes and deletes the library (sign-out, or offline support turned off). Opening it again waits
 * until the file is gone.
 */
export function deleteOfflineDb(): Promise<void> {
  const pending = opening;
  opening = undefined;
  deleting = closeAndDelete(pending);
  return deleting;
}
