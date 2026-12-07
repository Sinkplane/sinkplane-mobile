import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useLibraryPost } from '@/hooks/use-library-post';
import type { VideoPost } from '@/shared';
import { makeComments, makeVideoPost } from '@test/fixtures';
import { fetchedUrls, flush, freshLibraryDb, libraryVideo, mockFetch } from '@test/library-helpers';
import { items } from '@test/mocks/expo-secure-store';
import { mockSqlite } from '@test/mocks/expo-sqlite';
import { createQueryWrapper } from '@test/query-wrapper';

import { deleteOfflineDb } from '@/utils/offline/offline-db';
import { saveComments, savePostDetail } from '@/utils/offline/offline-details';
import { savePosts } from '@/utils/offline/offline-posts';

const PREFS_KEY = 'sinkplane.offline.preferences';
const POST_ID = 'p1';

const remote = (title = 'Fresh from Floatplane'): VideoPost =>
  makeVideoPost(libraryVideo(POST_ID, { title }), { title });

const setLevel = (level: 'none' | 'metadata' | 'comments'): void => {
  items.set(PREFS_KEY, JSON.stringify({ level, since: null }));
};

const clients: QueryClient[] = [];
let errorSpy: jest.SpyInstance;

beforeEach(async () => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await deleteOfflineDb();
});

afterEach(() => {
  clients.forEach((client) => {
    client.clear();
  });
  clients.length = 0;
  errorSpy.mockRestore();
});

function render(sync: Parameters<typeof useLibraryPost>[1], postId = POST_ID) {
  const query = createQueryWrapper();
  clients.push(query.client);
  return renderHook(
    ({ current }: { current: Parameters<typeof useLibraryPost>[1] }) =>
      useLibraryPost(postId, current),
    { wrapper: query.wrapper, initialProps: { current: sync } },
  );
}

const offlineSync = { post: undefined, token: undefined } as const;

describe('useLibraryPost: offline support off', () => {
  it.each([
    ['before the wizard was completed', undefined],
    ['at the none level', 'none' as const],
  ])('keeps out of the library %s', async (_name, level) => {
    if (level !== undefined) {
      setLevel(level);
    }
    const fetchMock = mockFetch(() => ({ body: [] }));

    const { result } = await render({ post: remote(), token: 'tok' });
    await flush(30);

    expect(result.current).toBeUndefined();
    expect(mockSqlite.exists('offline-library.db')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useLibraryPost: turned off after a copy was cached', () => {
  it('stops returning the cached copy once offline support is off', async () => {
    setLevel('metadata');
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID, { title: 'From the list' })]);
    const { result } = await render(offlineSync);
    await waitFor(() => {
      expect(result.current?.post.title).toBe('From the list');
    });

    await act(() => {
      clients[0]?.setQueryData(['offline-preferences'], { level: 'none', since: null });
    });

    await waitFor(() => {
      expect(result.current).toBeUndefined();
    });
  });
});

describe('useLibraryPost: reading the library', () => {
  beforeEach(() => {
    setLevel('metadata');
  });

  it("returns the library's copy of the post and its comments", async () => {
    const db = await freshLibraryDb();
    await savePosts(db, [libraryVideo(POST_ID, { title: 'From the list' })]);
    const detail = remote('From the details');
    await savePostDetail(db, detail);
    await saveComments(db, POST_ID, makeComments(POST_ID, 2));

    const { result } = await render(offlineSync);

    await waitFor(() => {
      expect(result.current?.post.title).toBe('From the details');
    });
    expect(result.current?.comments).toEqual(makeComments(POST_ID, 2));
  });

  it('falls back to the list entry before the details are synced', async () => {
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID, { title: 'From the list' })]);

    const { result } = await render(offlineSync);

    await waitFor(() => {
      expect(result.current?.post.title).toBe('From the list');
    });
    expect(result.current?.comments).toEqual([]);
  });

  it('is undefined for a post the library does not hold', async () => {
    await freshLibraryDb();

    const { result } = await render(offlineSync);
    await flush(30);

    expect(result.current).toBeUndefined();
  });
});

describe('useLibraryPost: refreshing online', () => {
  const commentsServed = (): ReturnType<typeof mockFetch> =>
    mockFetch((url) =>
      url.pathname === '/api/v3/comment'
        ? { body: makeComments(url.searchParams.get('blogPost') ?? '', 3) }
        : undefined,
    );

  it('saves the fresh post, and shows it', async () => {
    setLevel('metadata');
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID, { title: 'From the list' })]);
    const fetchMock = commentsServed();

    const { result } = await render({ post: remote(), token: 'tok' });

    await waitFor(() => {
      expect(result.current?.post.title).toBe('Fresh from Floatplane');
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refetches the comments too at the comments level', async () => {
    setLevel('comments');
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID)]);
    const fetchMock = commentsServed();

    const { result } = await render({ post: remote(), token: 'tok' });

    await waitFor(() => {
      expect(result.current?.comments).toEqual(makeComments(POST_ID, 3));
    });
    expect(fetchedUrls(fetchMock).map((url) => url.searchParams.get('blogPost'))).toEqual([
      POST_ID,
    ]);
  });

  it('does not save a post the library does not hold', async () => {
    setLevel('comments');
    await freshLibraryDb();
    const fetchMock = commentsServed();

    const { result } = await render({ post: remote(), token: 'tok' });
    await flush(30);

    expect(result.current).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits for the post, and for a token', async () => {
    setLevel('metadata');
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID, { title: 'From the list' })]);

    const { result, rerender } = await render({ post: undefined, token: 'tok' });
    await waitFor(() => {
      expect(result.current?.post.title).toBe('From the list');
    });
    await rerender({ current: { post: remote(), token: null } });
    await flush(30);
    expect(result.current?.post.title).toBe('From the list');
    await rerender({ current: { post: remote(), token: undefined } });
    await flush(30);
    expect(result.current?.post.title).toBe('From the list');

    await rerender({ current: { post: remote(), token: 'tok' } });
    await waitFor(() => {
      expect(result.current?.post.title).toBe('Fresh from Floatplane');
    });
  });

  it("does not save another post's details", async () => {
    setLevel('metadata');
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID, { title: 'From the list' })]);
    const other = makeVideoPost(libraryVideo('other', { title: 'Other post' }));

    const { result } = await render({ post: other, token: 'tok' });
    await flush(30);

    expect(result.current?.post.title).toBe('From the list');
  });

  it('logs a failed refresh and keeps showing the saved copy', async () => {
    setLevel('comments');
    await savePosts(await freshLibraryDb(), [libraryVideo(POST_ID, { title: 'From the list' })]);
    mockFetch(() => ({ status: 500, text: 'down' }));

    const { result } = await render({ post: remote(), token: 'tok' });

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        '[Offline] Could not refresh a saved post',
        expect.any(Error),
      );
    });
    expect(result.current?.post.title).toBe('From the list');
  });
});
