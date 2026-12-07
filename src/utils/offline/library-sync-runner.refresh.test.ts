import { makeVideoPost } from '@test/fixtures';
import {
  fetchedUrls,
  libraryVideo,
  mockFetchFailing,
  postRow,
  serveLibrary,
} from '@test/library-helpers';

import { clearLibrary, refreshLibraryPost } from './library-sync-runner';
import { readLibraryPost } from './offline-details';
import { offlineDb } from './offline-db';
import { savePosts } from './offline-posts';

const TOKEN = 'tok';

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
