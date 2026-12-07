import type { SQLiteDatabase } from 'expo-sqlite';

import { gamingCreator, makeComments, techCreator } from '@test/fixtures';
import {
  deferred,
  fetchedUrls,
  flush,
  libraryVideo,
  releasedAt,
  serveLibrary,
  series,
} from '@test/library-helpers';
import { mockSqlite } from '@test/mocks/expo-sqlite';
import { items } from '@test/mocks/expo-secure-store';

import { applyLibraryChoice, type LibraryChoice } from './library-setup';
import { clearLibrary, getLibrarySyncStatus, syncLibrary } from './library-sync-runner';
import { offlineDb } from './offline-db';
import { readLibraryPost, saveComments } from './offline-details';
import { countPosts, readCreators, savePosts } from './offline-posts';
import type { CreatorCount } from './library-estimate';
import type { OfflinePreferences } from './offline-preferences';

const DB_NAME = 'offline-library.db';
const PREFS_KEY = 'sinkplane.offline.preferences';

const count = (
  creatorId: string,
  posts: ReturnType<typeof series>,
  complete = false,
): CreatorCount => ({ creatorId, posts, complete });

const choice = (
  preferences: OfflinePreferences,
  counts: readonly CreatorCount[] = [],
  creators = [techCreator],
): LibraryChoice => ({ token: 'tok', preferences, creators, counts });

const savedPreferences = (): unknown =>
  items.has(PREFS_KEY) ? JSON.parse(items.get(PREFS_KEY) ?? '') : undefined;

const backfill = (creatorId: string): unknown =>
  mockSqlite
    .raw(DB_NAME)
    .prepare(
      'SELECT backfill_offset AS offset, backfill_done AS done FROM creator_sync WHERE creator_id = ?',
    )
    .get(creatorId);

const postIds = (): string[] =>
  (
    mockSqlite.raw(DB_NAME).prepare('SELECT id FROM posts ORDER BY id').all() as { id: string }[]
  ).map((row) => row.id);

let gate = deferred();

/** Applies a choice whose started sync is held at its first list request (the gate). */
async function applyHeld(held: LibraryChoice): Promise<void> {
  await applyLibraryChoice(held);
  await flush();
}

/** Waits for the sync the choice started to finish. */
async function idle(): Promise<void> {
  for (let i = 0; i < 100 && getLibrarySyncStatus().running; i += 1) {
    await flush(5);
  }
}

beforeEach(async () => {
  gate = deferred();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await clearLibrary();
});

afterEach(async () => {
  gate.release();
  await idle();
});

describe('applyLibraryChoice: keeping a library', () => {
  it('saves the counted posts inside the range, and where each creator continues from', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });
    const since = releasedAt(24);

    await applyHeld(choice({ level: 'metadata', since }, [count(techCreator.id, series(40))]));

    expect(postIds()).toEqual(
      series(25)
        .map((video) => video.id)
        .sort((a, b) => a.localeCompare(b)),
    );
    expect(backfill(techCreator.id)).toEqual({ offset: 40, done: 1 });
  });

  it('is not done with a creator whose count stops short of the range', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });

    await applyHeld(
      choice({ level: 'metadata', since: releasedAt(100) }, [count(techCreator.id, series(40))]),
    );

    expect(await countPosts(await offlineDb())).toBe(40);
    expect(backfill(techCreator.id)).toEqual({ offset: 40, done: 0 });
  });

  it('saves every counted post when keeping everything, undated ones too', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });
    const posts = [...series(3), libraryVideo('undated', { releaseDate: null })];

    await applyHeld(
      choice({ level: 'comments', since: null }, [count(techCreator.id, posts, true)]),
    );

    expect(postIds()).toEqual(['p0', 'p1', 'p2', 'undated']);
    expect(backfill(techCreator.id)).toEqual({ offset: 4, done: 1 });
  });

  it('removes saved posts older than the range (undated ones too)', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });
    const db = await offlineDb();
    await savePosts(db, [
      libraryVideo('ancient', { releaseDate: releasedAt(500) }),
      libraryVideo('undated', { releaseDate: null }),
      libraryVideo('p1', { releaseDate: releasedAt(1) }),
    ]);

    await applyHeld(choice({ level: 'metadata', since: releasedAt(10) }));

    expect(postIds()).toEqual(['p1']);
  });

  it('keeps every saved post when the range is everything', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });
    const db = await offlineDb();
    await savePosts(db, [
      libraryVideo('ancient', { releaseDate: releasedAt(500) }),
      libraryVideo('undated', { releaseDate: null }),
    ]);

    await applyHeld(choice({ level: 'metadata', since: null }));

    expect(postIds()).toEqual(['ancient', 'undated']);
  });

  describe('saved comments', () => {
    const savedCommentCount = async (): Promise<number | undefined> =>
      (await readLibraryPost(await offlineDb(), 'p1'))?.comments.length;
    const seedComments = async (): Promise<void> => {
      const db = await offlineDb();
      await savePosts(db, [libraryVideo('p1', { releaseDate: releasedAt(1) })]);
      await saveComments(db, 'p1', makeComments('p1', 2));
    };

    it('drops them, and marks them unsynced, when the level goes from comments to metadata', async () => {
      serveLibrary({ posts: {}, gate: gate.promise });
      await seedComments();

      await applyHeld(choice({ level: 'metadata', since: null }));

      expect(await savedCommentCount()).toBe(0);
      const row = mockSqlite
        .raw(DB_NAME)
        .prepare('SELECT comments_synced AS synced FROM posts WHERE id = ?')
        .get('p1');
      expect(row).toEqual({ synced: 0 });
    });

    it('keeps them at the comments level', async () => {
      serveLibrary({ posts: {}, gate: gate.promise });
      await seedComments();

      await applyHeld(choice({ level: 'comments', since: null }));

      expect(await savedCommentCount()).toBe(2);
    });
  });

  it('remembers the subscribed creators', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });

    await applyHeld(choice({ level: 'metadata', since: null }, [], [gamingCreator, techCreator]));

    expect(await readCreators(await offlineDb())).toEqual([gamingCreator, techCreator]);
  });

  it('saves the choice, and tells the list the library changed', async () => {
    serveLibrary({ posts: {}, gate: gate.promise });
    const before = getLibrarySyncStatus().version;

    await applyHeld(choice({ level: 'comments', since: releasedAt(30) }));

    expect(savedPreferences()).toEqual({ level: 'comments', since: releasedAt(30) });
    // One bump for the saved posts; the started sync is held up on its first list request.
    expect(getLibrarySyncStatus().version).toBe(before + 1);
  });

  it('starts the sync for the rest: new posts, then details and comments', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(30) } });

    await applyLibraryChoice(
      choice({ level: 'comments', since: null }, [count(techCreator.id, series(20))]),
    );
    expect(getLibrarySyncStatus().running).toBe(true);
    await idle();

    const urls = fetchedUrls(fetchMock);
    expect(urls.some((url) => url.pathname === '/api/v3/content/creator')).toBe(true);
    expect(urls.filter((url) => url.pathname === '/api/v3/comment')).toHaveLength(30);
    expect(await countPosts(await offlineDb())).toBe(30);
  });

  it('stops a sync that was running before it saves anything', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(5) }, gate: gate.promise });
    void syncLibrary({
      token: 'tok',
      preferences: { level: 'metadata', since: null },
      creators: [techCreator],
    });
    await flush();

    const applying = applyLibraryChoice(choice({ level: 'metadata', since: null }));
    gate.release();
    await applying;
    await idle();

    expect(getLibrarySyncStatus().running).toBe(false);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('leaves the choice unsaved, and starts no sync, when the library cannot be saved', async () => {
    mockSqlite.failOpen = new Error('no storage');
    const fetchMock = serveLibrary({ posts: {} });

    await expect(
      applyLibraryChoice(
        choice({ level: 'metadata', since: null }, [count(techCreator.id, series(3))]),
      ),
    ).rejects.toThrow('no storage');

    expect(savedPreferences()).toBeUndefined();
    expect(getLibrarySyncStatus().running).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('can be tried again after a failure', async () => {
    mockSqlite.failOpen = new Error('no storage');
    serveLibrary({ posts: {} });
    await expect(applyLibraryChoice(choice({ level: 'metadata', since: null }))).rejects.toThrow();
    mockSqlite.failOpen = undefined;

    await applyLibraryChoice(choice({ level: 'metadata', since: null }));
    await idle();

    expect(savedPreferences()).toEqual({ level: 'metadata', since: null });
  });
});

describe('applyLibraryChoice: keeping nothing', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    db = await offlineDb();
    await savePosts(db, series(3));
  });

  it('deletes the library and saves the choice', async () => {
    await applyLibraryChoice(choice({ level: 'none', since: null }));

    expect(mockSqlite.exists(DB_NAME)).toBe(false);
    expect(savedPreferences()).toEqual({ level: 'none', since: null });
  });

  it('starts no sync, and ignores the counts', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(3) } });

    await applyLibraryChoice(
      choice({ level: 'none', since: null }, [count(techCreator.id, series(3))]),
    );
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getLibrarySyncStatus().running).toBe(false);
    expect(mockSqlite.exists(DB_NAME)).toBe(false);
  });

  it('keeps the version, so the list does not reopen the deleted library', async () => {
    const before = getLibrarySyncStatus().version;

    await applyLibraryChoice(choice({ level: 'none', since: null }));

    expect(getLibrarySyncStatus().version).toBe(before);
  });
});
