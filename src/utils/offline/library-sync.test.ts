import type { SQLiteDatabase } from 'expo-sqlite';

import { AssDass, type Video } from '@/shared';
import {
  backfillRow,
  fetchedUrls,
  freshLibraryDb,
  libraryVideo,
  mockFetch,
  releasedAt,
  serveCreators,
  series,
} from '@test/library-helpers';

import { countPosts, listPosts, savePosts } from './offline-posts';
import {
  continueBackfill,
  fetchLibraryPage,
  isLastPage,
  syncNewPosts,
  writeBackfill,
} from './library-sync';

const TOKEN = 'tok';
const noop = (): void => undefined;
const CREATOR = 'creator-tech';
/** Serves the one creator's posts. */
const serveOne = (posts: readonly Video[], onRequest: (offset: number) => void = noop): jest.Mock =>
  serveCreators({ [CREATOR]: posts }, (_id, offset) => {
    onRequest(offset);
  });

const offsetsRequested = (fetchMock: jest.Mock): (string | null)[] =>
  fetchedUrls(fetchMock).map((url) => url.searchParams.get('fetchAfter'));

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await freshLibraryDb();
});

const savedIds = async (): Promise<string[]> =>
  (await listPosts(db, { creatorIds: [CREATOR], sort: AssDass.DESC, limit: 500, offset: 0 })).map(
    (video) => video.id,
  );

const live = (): AbortSignal => new AbortController().signal;
const sync = (since: string | null = null) => ({ db, token: TOKEN, creatorId: CREATOR, since });

describe('fetchLibraryPage', () => {
  it('lists a creator newest first, 20 posts from the offset', async () => {
    const fetchMock = serveOne(series(30));

    const page = await fetchLibraryPage(TOKEN, CREATOR, 20);

    expect(page.map((video) => video.id)).toEqual(
      series(30)
        .slice(20)
        .map((video) => video.id),
    );
    const query = Object.fromEntries(fetchedUrls(fetchMock)[0]?.searchParams ?? []);
    expect(query).toMatchObject({
      id: CREATOR,
      limit: '20',
      fetchAfter: '20',
      sort: 'DESC',
      search: '',
    });
    expect(query).not.toHaveProperty('channel');
  });
});

describe('isLastPage', () => {
  const full = series(20);

  it('is true for a short page, or an empty one', () => {
    expect(isLastPage(series(19), null)).toBe(true);
    expect(isLastPage([], null)).toBe(true);
  });

  it('is false for a full page inside the range', () => {
    expect(isLastPage(full, null)).toBe(false);
    expect(isLastPage(full, releasedAt(19))).toBe(false);
  });

  it('is true once a post falls before the start date', () => {
    expect(isLastPage(full, releasedAt(18))).toBe(true);
  });

  it('is true when a post has no release date and the range has a start', () => {
    const page = [...series(19), libraryVideo('undated', { releaseDate: null })];

    expect(isLastPage(page, releasedAt(40))).toBe(true);
    expect(isLastPage(page, null)).toBe(false);
  });
});

describe('syncNewPosts', () => {
  it('stops paging once aborted, after the page in flight is saved', async () => {
    const controller = new AbortController();
    const fetchMock = serveOne(series(60), () => {
      controller.abort();
    });

    await syncNewPosts(sync(), controller.signal);

    expect(offsetsRequested(fetchMock)).toEqual(['0']);
    expect(await countPosts(db)).toBe(20);
  });

  it('does not request anything when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = serveOne(series(60));

    await syncNewPosts(sync(), controller.signal);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await countPosts(db)).toBe(0);
  });

  it('saves every page of a creator it has not seen', async () => {
    const fetchMock = serveOne(series(45));

    await syncNewPosts(sync(), live());

    expect(await countPosts(db)).toBe(45);
    expect(offsetsRequested(fetchMock)).toEqual(['0', '20', '40']);
  });

  it('stops at the short page', async () => {
    const fetchMock = serveOne(series(19));

    await syncNewPosts(sync(), live());

    expect(await countPosts(db)).toBe(19);
    expect(offsetsRequested(fetchMock)).toEqual(['0']);
  });

  it('asks for one more page after a full one, and stops at the empty one', async () => {
    const fetchMock = serveOne(series(20));

    await syncNewPosts(sync(), live());

    expect(await countPosts(db)).toBe(20);
    expect(offsetsRequested(fetchMock)).toEqual(['0', '20']);
  });

  it('stops at a page holding a post the library already has, after saving it', async () => {
    await savePosts(db, series(50).slice(5, 6));
    const fetchMock = serveOne(series(50));

    await syncNewPosts(sync(), live());

    expect(offsetsRequested(fetchMock)).toEqual(['0']);
    expect(await countPosts(db)).toBe(20);
  });

  it('keeps paging while the pages are all new, then stops at a known post', async () => {
    await savePosts(db, series(100).slice(25, 26));
    const fetchMock = serveOne(series(100));

    await syncNewPosts(sync(), live());

    expect(offsetsRequested(fetchMock)).toEqual(['0', '20']);
    expect(await countPosts(db)).toBe(40);
  });

  it('stops at the end of the range, saving only the posts inside it', async () => {
    const fetchMock = serveOne(series(100));

    await syncNewPosts(sync(releasedAt(25)), live());

    expect(offsetsRequested(fetchMock)).toEqual(['0', '20']);
    expect(await savedIds()).toEqual(series(26).map((video) => video.id));
  });

  it('keeps a post released exactly at the start date', async () => {
    serveOne(series(10));

    await syncNewPosts(sync(releasedAt(9)), live());

    expect(await countPosts(db)).toBe(10);
  });

  it('leaves out posts with no release date when the range has a start, but keeps them otherwise', async () => {
    const posts = [...series(3), libraryVideo('undated', { releaseDate: null })];
    serveOne(posts);

    await syncNewPosts(sync(releasedAt(10)), live());
    expect(await countPosts(db)).toBe(3);

    await syncNewPosts(sync(null), live());
    expect(await countPosts(db)).toBe(4);
  });

  it('rejects when Floatplane fails', async () => {
    mockFetch(() => ({ status: 500, text: 'down' }));

    await expect(syncNewPosts(sync(), live())).rejects.toThrow(
      'Failed to fetch videos: 500 - down',
    );
  });
});

describe('writeBackfill', () => {
  it('stores where the download got to, and replaces it', async () => {
    await writeBackfill(db, CREATOR, { offset: 40, done: false });
    expect(backfillRow(CREATOR)).toEqual({ creatorId: CREATOR, offset: 40, done: 0 });

    await writeBackfill(db, CREATOR, { offset: 45, done: true });
    expect(backfillRow(CREATOR)).toEqual({ creatorId: CREATOR, offset: 45, done: 1 });
  });
});

describe('continueBackfill', () => {
  const live = (): AbortSignal => new AbortController().signal;

  it('downloads a creator from the start, back to the beginning', async () => {
    const fetchMock = serveOne(series(45));

    await continueBackfill(sync(), live());

    expect(offsetsRequested(fetchMock)).toEqual(['0', '20', '40']);
    expect(await countPosts(db)).toBe(45);
    expect(backfillRow(CREATOR)).toEqual({ creatorId: CREATOR, offset: 45, done: 1 });
  });

  it('resumes from the stored offset', async () => {
    await writeBackfill(db, CREATOR, { offset: 40, done: false });
    const fetchMock = serveOne(series(65));

    await continueBackfill(sync(), live());

    expect(offsetsRequested(fetchMock)).toEqual(['40', '60']);
    expect(await savedIds()).toEqual(
      series(65)
        .slice(40)
        .map((video) => video.id),
    );
    expect(backfillRow(CREATOR)).toMatchObject({ offset: 65, done: 1 });
  });

  it('does nothing for a creator that is done', async () => {
    await writeBackfill(db, CREATOR, { offset: 45, done: true });
    const fetchMock = serveOne(series(100));

    await continueBackfill(sync(), live());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(backfillRow(CREATOR)).toMatchObject({ offset: 45, done: 1 });
  });

  it('stores its progress after every page', async () => {
    const seen: unknown[] = [];
    serveOne(series(45), () => {
      seen.push(backfillRow(CREATOR));
    });

    await continueBackfill(sync(), live());

    expect(seen).toEqual([
      undefined,
      { creatorId: CREATOR, offset: 20, done: 0 },
      { creatorId: CREATOR, offset: 40, done: 0 },
    ]);
  });

  it('stops when aborted, with the page it was on saved and the progress stored', async () => {
    const controller = new AbortController();
    const fetchMock = serveOne(series(100), (offset) => {
      if (offset === 20) {
        controller.abort();
      }
    });

    await continueBackfill(sync(), controller.signal);

    expect(offsetsRequested(fetchMock)).toEqual(['0', '20']);
    expect(await countPosts(db)).toBe(40);
    expect(backfillRow(CREATOR)).toMatchObject({ offset: 40, done: 0 });
  });

  it('does not start when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = serveOne(series(100));

    await continueBackfill(sync(), controller.signal);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(backfillRow(CREATOR)).toBeUndefined();
  });

  it('is done at the end of the range, keeping only the posts inside it', async () => {
    serveOne(series(100));

    await continueBackfill(sync(releasedAt(25)), live());

    expect(await savedIds()).toEqual(series(26).map((video) => video.id));
    expect(backfillRow(CREATOR)).toMatchObject({ offset: 40, done: 1 });
  });

  it('rejects when Floatplane fails, keeping the progress it made', async () => {
    const posts = series(100);
    mockFetch((url) => {
      const offset = Number(url.searchParams.get('fetchAfter'));
      return offset >= 20 ? { status: 500, text: 'down' } : { body: posts.slice(0, 20) };
    });

    await expect(continueBackfill(sync(), live())).rejects.toThrow('down');

    expect(backfillRow(CREATOR)).toMatchObject({ offset: 20, done: 0 });
    expect(await countPosts(db)).toBe(20);
  });
});
