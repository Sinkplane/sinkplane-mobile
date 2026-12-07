import { gamingCreator, techCreator } from '@test/fixtures';
import {
  deferred,
  fetchedUrls,
  flush,
  mockFetchFailing,
  serveLibrary,
  series,
  syncFlags,
} from '@test/library-helpers';
import { mockSqlite } from '@test/mocks/expo-sqlite';

import {
  clearLibrary,
  getLibrarySyncStatus,
  markLibraryChanged,
  stopLibrarySync,
  subscribeLibrarySync,
  syncLibrary,
  type LibrarySyncJob,
  type LibrarySyncStatus,
} from './library-sync-runner';
import { offlineDb } from './offline-db';
import { readLibraryPost } from './offline-details';
import { countPosts, readCreators } from './offline-posts';

const TOKEN = 'tok';
const DB_NAME = 'offline-library.db';

const job = (
  level: 'metadata' | 'comments' = 'metadata',
  creators = [techCreator],
): LibrarySyncJob => ({
  token: TOKEN,
  preferences: { level, since: null },
  creators,
});

let errorSpy: jest.SpyInstance;

beforeEach(async () => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await clearLibrary();
  errorSpy.mockClear();
});

afterEach(() => {
  errorSpy.mockRestore();
});

/** Every status the sync publishes while `body` runs. */
async function recordStatuses(body: () => Promise<void>): Promise<LibrarySyncStatus[]> {
  const seen: LibrarySyncStatus[] = [];
  const stop = subscribeLibrarySync(() => seen.push(getLibrarySyncStatus()));
  await body();
  await flush();
  stop();
  return seen;
}

const listRequests = (fetchMock: jest.Mock, creatorId?: string) =>
  fetchedUrls(fetchMock).filter(
    (url) =>
      url.pathname === '/api/v3/content/creator' &&
      (creatorId === undefined || url.searchParams.get('id') === creatorId),
  );

const postRequests = (fetchMock: jest.Mock) =>
  fetchedUrls(fetchMock).filter((url) => url.pathname === '/api/v3/content/post');

describe('syncLibrary', () => {
  it('saves the creators, their posts and every post details', async () => {
    serveLibrary({ posts: { [techCreator.id]: series(3) } });

    await syncLibrary(job());

    const db = await offlineDb();
    expect(await readCreators(db)).toEqual([techCreator]);
    expect(await countPosts(db)).toBe(3);
    expect(syncFlags().map((flags) => flags.d)).toEqual([1, 1, 1]);
  });

  it('syncs every creator, in turn', async () => {
    const fetchMock = serveLibrary({
      posts: {
        [techCreator.id]: series(2, techCreator, 't'),
        [gamingCreator.id]: series(3, gamingCreator, 'g'),
      },
    });

    await syncLibrary(job('metadata', [techCreator, gamingCreator]));

    expect(await countPosts(await offlineDb())).toBe(5);
    const order = listRequests(fetchMock).map((url) => url.searchParams.get('id'));
    // Each creator: the new-posts pass, then the backfill.
    expect(order).toEqual([techCreator.id, techCreator.id, gamingCreator.id, gamingCreator.id]);
  });

  it('is running until it finishes, then idle without an error', async () => {
    serveLibrary({ posts: { [techCreator.id]: series(2) } });
    const before = getLibrarySyncStatus();

    const seen = await recordStatuses(() => syncLibrary(job()));

    expect(seen[0]).toMatchObject({ running: true, error: undefined });
    expect(seen.at(-1)).toMatchObject({ running: false, pending: 0, error: undefined });
    expect(getLibrarySyncStatus()).toMatchObject({ running: false, pending: 0, error: undefined });
    // Once for the lists, once more when the details (and their caption text) are in.
    expect(getLibrarySyncStatus().version).toBe(before.version + 2);
  });

  it('reports the posts still waiting for details as it goes', async () => {
    serveLibrary({ posts: { [techCreator.id]: series(3) } });

    const seen = await recordStatuses(() => syncLibrary(job()));

    const pending = seen.map((status) => status.pending);
    expect(pending).toContain(3);
    expect(pending).toContain(2);
    expect(pending).toContain(1);
    expect(pending.at(-1)).toBe(0);
  });

  it('bumps the version once the lists are in, before the details are, and again after them', async () => {
    serveLibrary({ posts: { [techCreator.id]: series(2) } });
    const start = getLibrarySyncStatus().version;
    const bumps: { version: number; detailsSynced: number }[] = [];
    const detailsSynced = (): number => syncFlags().filter((row) => row.d === 1).length;
    const stop = subscribeLibrarySync(() => {
      const { version } = getLibrarySyncStatus();
      if (version !== (bumps.at(-1)?.version ?? start)) {
        bumps.push({ version, detailsSynced: detailsSynced() });
      }
    });

    await syncLibrary(job());
    stop();

    expect(bumps).toEqual([
      { version: start + 1, detailsSynced: 0 },
      { version: start + 2, detailsSynced: 2 },
    ]);
  });

  it('keeps comments only at the comments level', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(2) } });
    await syncLibrary(job('metadata'));
    const commentRequests = (): number =>
      fetchedUrls(fetchMock).filter((url) => url.pathname === '/api/v3/comment').length;
    expect(commentRequests()).toBe(0);
    await clearLibrary();

    await syncLibrary(job('comments'));

    expect(commentRequests()).toBe(2);
    const db = await offlineDb();
    expect((await readLibraryPost(db, 'p0'))?.comments).toHaveLength(2);
    expect(getLibrarySyncStatus().pending).toBe(0);
  });

  it('runs one sync at a time: asking while one is going returns that one', async () => {
    const gate = deferred();
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(2) }, gate: gate.promise });

    const first = syncLibrary(job());
    const second = syncLibrary(job());
    await flush();
    expect(second).toBe(first);
    expect(getLibrarySyncStatus().running).toBe(true);
    expect(listRequests(fetchMock)).toHaveLength(1);

    gate.release();
    await first;

    expect(getLibrarySyncStatus().running).toBe(false);
    expect(await countPosts(await offlineDb())).toBe(2);
  });

  it('starts a new run once the last one is over', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(2) } });

    const first = syncLibrary(job());
    await first;
    const second = syncLibrary(job());
    await second;

    expect(second).not.toBe(first);
    expect(listRequests(fetchMock).length).toBeGreaterThanOrEqual(2);
  });

  it('reports a failure instead of throwing, and logs it', async () => {
    serveLibrary({ posts: {}, failList: true });

    await expect(syncLibrary(job())).resolves.toBeUndefined();

    expect(getLibrarySyncStatus()).toMatchObject({
      running: false,
      error: 'Failed to fetch videos: 500 - list down',
    });
    expect(errorSpy).toHaveBeenCalledWith('[Offline] Library sync failed', expect.any(Error));
  });

  it('reports a failure that is not an Error as text', async () => {
    mockFetchFailing('plain failure');

    await syncLibrary(job());

    expect(getLibrarySyncStatus().error).toBe('plain failure');
  });

  it('clears the last error when the next run starts', async () => {
    serveLibrary({ posts: {}, failList: true });
    await syncLibrary(job());
    expect(getLibrarySyncStatus().error).toBeDefined();

    const gate = deferred();
    serveLibrary({ posts: { [techCreator.id]: series(1) }, gate: gate.promise });
    const run = syncLibrary(job());

    expect(getLibrarySyncStatus()).toMatchObject({ running: true, error: undefined });
    gate.release();
    await run;
    expect(getLibrarySyncStatus().error).toBeUndefined();
  });

  it('fails when the library cannot be opened', async () => {
    mockSqlite.failOpen = new Error('no storage');
    serveLibrary({ posts: {} });

    await syncLibrary(job());

    expect(getLibrarySyncStatus().error).toBe('no storage');
  });
});

describe('stopLibrarySync', () => {
  it('resolves at once when nothing is running', async () => {
    await expect(stopLibrarySync()).resolves.toBeUndefined();
    expect(getLibrarySyncStatus().running).toBe(false);
  });

  it('aborts the sync and waits for it to wind down', async () => {
    const gate = deferred();
    const fetchMock = serveLibrary({
      posts: {
        [techCreator.id]: series(3, techCreator, 't'),
        [gamingCreator.id]: series(3, gamingCreator, 'g'),
      },
      gate: gate.promise,
    });
    void syncLibrary(job('metadata', [techCreator, gamingCreator]));
    await flush();

    const stopped = stopLibrarySync();
    gate.release();
    await stopped;

    expect(getLibrarySyncStatus().running).toBe(false);
    expect(listRequests(fetchMock, gamingCreator.id)).toHaveLength(0);
    expect(listRequests(fetchMock, techCreator.id)).toHaveLength(1);
    expect(postRequests(fetchMock)).toHaveLength(0);
    expect(getLibrarySyncStatus().error).toBeUndefined();
  });

  it('lets a new sync start afterwards', async () => {
    const gate = deferred();
    serveLibrary({ posts: { [techCreator.id]: series(2) }, gate: gate.promise });
    void syncLibrary(job());
    const stopped = stopLibrarySync();
    gate.release();
    await stopped;

    await syncLibrary(job());

    expect(await countPosts(await offlineDb())).toBe(2);
  });
});

describe('clearLibrary', () => {
  it('deletes the library and resets the status, keeping the version', async () => {
    serveLibrary({ posts: { [techCreator.id]: series(2) }, failingPosts: new Set(['p0']) });
    await syncLibrary(job());
    expect(mockSqlite.exists(DB_NAME)).toBe(true);
    expect(getLibrarySyncStatus().pending).toBeGreaterThan(0);
    const before = getLibrarySyncStatus().version;

    await clearLibrary();

    expect(mockSqlite.exists(DB_NAME)).toBe(false);
    expect(getLibrarySyncStatus()).toEqual({
      running: false,
      pending: 0,
      error: undefined,
      version: before,
    });
    expect(await countPosts(await offlineDb())).toBe(0);
  });

  it('stops a running sync first', async () => {
    const gate = deferred();
    const fetchMock = serveLibrary({
      posts: { [techCreator.id]: series(2) },
      gate: gate.promise,
    });
    const run = syncLibrary(job());
    await flush();

    const cleared = clearLibrary();
    gate.release();
    await cleared;
    await run;

    expect(getLibrarySyncStatus().running).toBe(false);
    expect(postRequests(fetchMock)).toHaveLength(0);
    expect(mockSqlite.exists(DB_NAME)).toBe(false);
  });

  it('clears the error of a failed run', async () => {
    serveLibrary({ posts: {}, failList: true });
    await syncLibrary(job());

    await clearLibrary();

    expect(getLibrarySyncStatus().error).toBeUndefined();
  });
});

describe('markLibraryChanged and subscribeLibrarySync', () => {
  it('bumps the version and tells the subscribers', () => {
    const listener = jest.fn();
    const stop = subscribeLibrarySync(listener);
    const before = getLibrarySyncStatus();

    markLibraryChanged();

    expect(getLibrarySyncStatus()).toEqual({ ...before, version: before.version + 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('stops telling a subscriber that unsubscribed', () => {
    const listener = jest.fn();
    subscribeLibrarySync(listener)();

    markLibraryChanged();

    expect(listener).not.toHaveBeenCalled();
  });
});
