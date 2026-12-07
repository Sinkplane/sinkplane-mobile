import { makeVideoPost } from '@test/fixtures';
import {
  fetchedUrls,
  libraryVideo,
  mockFetchFailing,
  postRow,
  serveLibrary,
} from '@test/library-helpers';

import { clearLibrary, refreshLibraryPost, stopLibrarySync } from './library-sync-runner';
import { deleteAllComments, readLibraryPost } from './offline-details';
import { offlineDb } from './offline-db';
import { savePosts } from './offline-posts';

const TOKEN = 'tok';

const nextTick = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Lets pending work run until `done()` holds (a few ticks at most). */
async function settleUntil(done: () => boolean): Promise<void> {
  for (let tick = 0; tick < 50 && !done(); tick += 1) {
    await nextTick();
  }
}

beforeEach(async () => {
  await clearLibrary();
});

describe('refreshLibraryPost', () => {
  const post = makeVideoPost(libraryVideo('p1', { title: 'Fresh title' }), {
    title: 'Fresh title',
  });

  it('ignores a post the library does not hold', async () => {
    const fetchMock = serveLibrary({ posts: {} });
    await savePosts(await offlineDb(), [libraryVideo('other')]);

    await refreshLibraryPost(TOKEN, post, true);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await readLibraryPost(await offlineDb(), 'p1')).toBeUndefined();
  });

  it('saves the post details and reactions, without marking the details synced', async () => {
    const fetchMock = serveLibrary({ posts: {} });
    const db = await offlineDb();
    await savePosts(db, [libraryVideo('p1')]);

    await refreshLibraryPost(TOKEN, post, false);

    expect((await readLibraryPost(db, 'p1'))?.post.title).toBe('Fresh title');
    expect(postRow('p1')).toMatchObject({ detailsSynced: 0, commentsSynced: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refetches the comments when they are kept', async () => {
    const fetchMock = serveLibrary({ posts: {} });
    const db = await offlineDb();
    await savePosts(db, [libraryVideo('p1')]);

    await refreshLibraryPost(TOKEN, post, true);

    expect((await readLibraryPost(db, 'p1'))?.comments.map((comment) => comment.id)).toEqual([
      'p1-comment-1',
      'p1-comment-2',
    ]);
    expect(fetchedUrls(fetchMock).map((url) => url.pathname)).toEqual(['/api/v3/comment']);
  });

  it('rejects when the comments cannot be fetched, keeping the saved details', async () => {
    mockFetchFailing();
    const db = await offlineDb();
    await savePosts(db, [libraryVideo('p1')]);

    await expect(refreshLibraryPost(TOKEN, post, true)).rejects.toThrow('offline');

    expect((await readLibraryPost(db, 'p1'))?.post.title).toBe('Fresh title');
  });
});

describe('refreshLibraryPost overtaken by a stop', () => {
  const post = makeVideoPost(libraryVideo('p1', { title: 'Fresh title' }), {
    title: 'Fresh title',
  });

  /** Holds the next request until `release` is called. */
  function holdNextRequest(fetchMock: jest.Mock): () => void {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const serve = fetchMock.getMockImplementation() as (...args: unknown[]) => Promise<Response>;
    fetchMock.mockImplementationOnce(async (...args: unknown[]) => {
      await gate;
      return serve(...args);
    });
    return release;
  }

  it('stopping waits for it, and it does not bring back comments deleted meanwhile', async () => {
    const fetchMock = serveLibrary({ posts: {} });
    const db = await offlineDb();
    await savePosts(db, [libraryVideo('p1')]);
    const release = holdNextRequest(fetchMock);

    const refreshing = refreshLibraryPost(TOKEN, post, true);
    // The details are saved and the comments request is held when the stop comes.
    await settleUntil(() => fetchMock.mock.calls.length > 0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    let stopped = false;
    const stopping = stopLibrarySync().then(() => {
      stopped = true;
    });
    await nextTick();
    expect(stopped).toBe(false);

    release();
    await refreshing;
    await stopping;
    await deleteAllComments(db);

    expect(stopped).toBe(true);
    expect((await readLibraryPost(db, 'p1'))?.post.title).toBe('Fresh title');
    expect((await readLibraryPost(db, 'p1'))?.comments).toEqual([]);
    expect(postRow('p1')).toMatchObject({ commentsSynced: 0 });
  });

  it('writes nothing once a stop came first, even its details', async () => {
    serveLibrary({ posts: {} });
    const db = await offlineDb();
    await savePosts(db, [libraryVideo('p1', { title: 'Saved title' })]);

    const refreshing = refreshLibraryPost(TOKEN, post, true);
    await stopLibrarySync();
    await refreshing;

    const saved = await readLibraryPost(db, 'p1');
    expect(saved?.post.title).toBe('Saved title');
    expect(saved?.comments).toEqual([]);
  });

  it('a refresh started after the stop writes as usual', async () => {
    serveLibrary({ posts: {} });
    const db = await offlineDb();
    await savePosts(db, [libraryVideo('p1')]);
    await stopLibrarySync();

    await refreshLibraryPost(TOKEN, post, true);

    const saved = await readLibraryPost(db, 'p1');
    expect(saved?.post.title).toBe('Fresh title');
    expect(saved?.comments).toHaveLength(2);
  });
});
