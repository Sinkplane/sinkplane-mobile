import type { SQLiteDatabase } from 'expo-sqlite';

import type { Creator, VideoPost } from '@/shared';
import { logError } from '@/utils/log';

import { fetchAllComments } from './library-api';
import { continueBackfill, syncNewPosts, syncPendingDetails } from './library-sync';
import { countPending, saveComments, savePostDetail } from './offline-details';
import { deleteOfflineDb, offlineDb } from './offline-db';
import type { OfflinePreferences } from './offline-preferences';
import { knownPostIds, saveCreators } from './offline-posts';

/** What the list's status line shows about the library sync. */
export interface LibrarySyncStatus {
  readonly running: boolean;
  /** Posts still waiting for their details (and comments). */
  readonly pending: number;
  /** The last run's failure, if it failed. */
  readonly error: string | undefined;
  /** Bumped whenever the list changed (lists synced, wizard saved): the list re-reads it. */
  readonly version: number;
}

export interface LibrarySyncJob {
  readonly token: string;
  readonly preferences: OfflinePreferences;
  readonly creators: readonly Creator[];
}

const IDLE: LibrarySyncStatus = { running: false, pending: 0, error: undefined, version: 0 };

let status = IDLE;
const listeners = new Set<() => void>();
let active: { readonly done: Promise<void>; readonly controller: AbortController } | undefined;

function setStatus(next: Partial<LibrarySyncStatus>): void {
  status = { ...status, ...next };
  for (const listener of listeners) {
    listener();
  }
}

export const getLibrarySyncStatus = (): LibrarySyncStatus => status;

/** Tells the list the library changed outside a sync (the wizard saved what it counted). */
export function markLibraryChanged(): void {
  setStatus({ version: status.version + 1 });
}

/** Subscribes to status changes (useSyncExternalStore's shape). */
export function subscribeLibrarySync(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const keepsComments = (job: LibrarySyncJob): boolean => job.preferences.level === 'comments';

async function refreshPending(db: SQLiteDatabase, job: LibrarySyncJob): Promise<void> {
  setStatus({ pending: await countPending(db, keepsComments(job)) });
}

/** New posts, then the rest of the range, for every creator in turn. */
async function syncLists(db: SQLiteDatabase, job: LibrarySyncJob, signal: AbortSignal) {
  for (const creator of job.creators) {
    if (signal.aborted) {
      return;
    }
    const sync = { db, token: job.token, creatorId: creator.id, since: job.preferences.since };
    await syncNewPosts(sync, signal);
    await continueBackfill(sync, signal);
  }
}

/** Read through a call: the signal can abort while a sync awaits (TypeScript assumes it can't). */
const isStopped = (signal: AbortSignal): boolean => signal.aborted;

/** Updates the pending count after a post, unless the sync was stopped (the database may be gone). */
function progressReporter(db: SQLiteDatabase, job: LibrarySyncJob, signal: AbortSignal) {
  return (): void => {
    if (!signal.aborted) {
      refreshPending(db, job).catch((error: unknown) => {
        logError('[Offline] Could not count the pending posts', error);
      });
    }
  };
}

/**
 * A stopped sync (sign-out, offline support off) leaves without touching the list: re-reading it
 * would reopen, and so recreate, the database being deleted.
 */
async function run(job: LibrarySyncJob, signal: AbortSignal): Promise<void> {
  const db = await offlineDb();
  await saveCreators(db, job.creators);
  await syncLists(db, job, signal);
  if (signal.aborted) {
    return;
  }
  markLibraryChanged();
  await refreshPending(db, job);
  await syncPendingDetails({
    db,
    token: job.token,
    withComments: keepsComments(job),
    signal,
    onProgress: progressReporter(db, job, signal),
  });
  if (!isStopped(signal)) {
    // Details add caption text to the search index: searches re-run with it.
    markLibraryChanged();
  }
}

/**
 * Brings the library up to date: each creator's new posts, the rest of the kept range, then the
 * details (and comments) of every post still missing them. One run at a time: asking while one is
 * going returns that run.
 */
export function syncLibrary(job: LibrarySyncJob): Promise<void> {
  if (active !== undefined) {
    return active.done;
  }
  const controller = new AbortController();
  setStatus({ running: true, error: undefined });
  const done = run(job, controller.signal)
    .catch((error: unknown) => {
      logError('[Offline] Library sync failed', error);
      setStatus({ error: error instanceof Error ? error.message : String(error) });
    })
    .finally(() => {
      active = undefined;
      setStatus({ running: false });
    });
  active = { done, controller };
  return done;
}

/** Stops the running sync (if any) and waits for it to wind down. */
export async function stopLibrarySync(): Promise<void> {
  const current = active;
  current?.controller.abort();
  stops += 1;
  await Promise.allSettled([current?.done, ...refreshes]);
}

/** Stops syncing and deletes the library (sign-out, or offline support turned off). */
export async function clearLibrary(): Promise<void> {
  await stopLibrarySync();
  await deleteOfflineDb();
  // The version stays: re-reading the list now would reopen (recreate) the deleted database.
  setStatus({ ...IDLE, version: status.version });
}

/** Video-page refreshes in flight: stopping waits for them too. */
const refreshes = new Set<Promise<void>>();
/** Counts stops: a refresh started before the latest one writes nothing more. */
let stops = 0;

async function refresh(
  token: string,
  post: VideoPost,
  options: { readonly withComments: boolean; readonly stopsAtStart: number },
): Promise<void> {
  const current = (): boolean => stops === options.stopsAtStart;
  const db = await offlineDb();
  if (!(await knownPostIds(db, [post.id])).has(post.id) || !current()) {
    return;
  }
  await savePostDetail(db, post);
  if (!options.withComments) {
    return;
  }
  const comments = await fetchAllComments(token, post.id);
  if (current()) {
    await saveComments(db, post.id, comments);
  }
}

/**
 * The video page, online: saves the post's fresh details and reactions, and refetches its comments
 * when they're kept. Only posts the library holds are refreshed, and a refresh overtaken by a stop
 * (sign-out, a new choice in the wizard) doesn't write: it could bring back deleted comments.
 */
export function refreshLibraryPost(
  token: string,
  post: VideoPost,
  withComments: boolean,
): Promise<void> {
  const running = refresh(token, post, { withComments, stopsAtStart: stops });
  refreshes.add(running);
  void running
    .catch(() => undefined)
    .finally(() => {
      refreshes.delete(running);
    });
  return running;
}
