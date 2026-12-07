import { act, renderHook, waitFor } from '@testing-library/react-native';

import {
  useLibraryCreators,
  useLibraryFeed,
  useLibraryPostCount,
  useLibrarySyncStatus,
  type LibraryFeedQuery,
} from '@/hooks/use-library';
import { AssDass, type Creator } from '@/shared';
import { gamingCreator, techCreator } from '@test/fixtures';
import { flush, freshLibraryDb, libraryVideo, series } from '@test/library-helpers';
import { mockSqlite } from '@test/mocks/expo-sqlite';
import { createQueryWrapper } from '@test/query-wrapper';

import { deleteOfflineDb } from '@/utils/offline/offline-db';
import { markLibraryChanged } from '@/utils/offline/library-sync-runner';
import { savePosts, saveCreators } from '@/utils/offline/offline-posts';

interface MockSession {
  token: string | null | undefined;
  creators: Creator[] | undefined;
  offline: boolean;
}

let mockSession: MockSession;

jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => mockSession,
}));

const idOf = (video: { id: string }): string => video.id;

const clients: { clear: () => void }[] = [];

beforeEach(async () => {
  mockSession = { token: 'tok', creators: [techCreator, gamingCreator], offline: false };
  await deleteOfflineDb();
});

afterEach(() => {
  clients.forEach((client) => {
    client.clear();
  });
  clients.length = 0;
});

function setup() {
  const query = createQueryWrapper();
  clients.push(query.client);
  return query;
}

const feedQuery = (overrides: Partial<LibraryFeedQuery> = {}): LibraryFeedQuery => ({
  creatorIds: [techCreator.id],
  sort: AssDass.DESC,
  ...overrides,
});

describe('useLibraryFeed', () => {
  it('pages the library 20 posts at a time, newest first', async () => {
    await savePosts(await freshLibraryDb(), series(45));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryFeed(feedQuery()), { wrapper });

    await waitFor(() => {
      expect(result.current.videos).toHaveLength(20);
    });
    expect(result.current.videos.map(idOf)).toEqual(series(20).map(idOf));
    expect(result.current.hasNextPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() => {
      expect(result.current.videos).toHaveLength(40);
    });
    expect(result.current.hasNextPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() => {
      expect(result.current.videos.map(idOf)).toEqual(series(45).map(idOf));
    });
    expect(result.current.hasNextPage).toBe(false);
  });

  it('has no next page after a short first page', async () => {
    await savePosts(await freshLibraryDb(), series(19));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryFeed(feedQuery()), { wrapper });

    await waitFor(() => {
      expect(result.current.videos).toHaveLength(19);
    });
    expect(result.current.hasNextPage).toBe(false);
  });

  it('has a next page after a full one, which turns out to be empty', async () => {
    await savePosts(await freshLibraryDb(), series(20));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryFeed(feedQuery()), { wrapper });

    await waitFor(() => {
      expect(result.current.videos).toHaveLength(20);
    });
    expect(result.current.hasNextPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() => {
      expect(result.current.hasNextPage).toBe(false);
    });
    expect(result.current.videos).toHaveLength(20);
  });

  it('is empty before anything is loaded, and for an empty library', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryFeed(feedQuery()), { wrapper });

    expect(result.current.videos).toEqual([]);
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.videos).toEqual([]);
  });

  it('filters, searches and sorts locally', async () => {
    await savePosts(await freshLibraryDb(), [
      libraryVideo('a', { title: 'Alpha cats', releaseDate: '2026-01-01T00:00:00.000Z' }),
      libraryVideo('b', { title: 'Beta dogs', releaseDate: '2026-01-02T00:00:00.000Z' }),
      libraryVideo('c', { title: 'Gamma cats', releaseDate: '2026-01-03T00:00:00.000Z' }),
    ]);
    const { wrapper } = setup();
    const { result, rerender } = await renderHook(
      ({ query }: { query: LibraryFeedQuery }) => useLibraryFeed(query),
      { wrapper, initialProps: { query: feedQuery({ search: 'cats', sort: AssDass.ASC }) } },
    );

    await waitFor(() => {
      expect(result.current.videos.map(idOf)).toEqual(['a', 'c']);
    });

    await rerender({ query: feedQuery({ search: 'cats', sort: AssDass.DESC }) });
    await waitFor(() => {
      expect(result.current.videos.map(idOf)).toEqual(['c', 'a']);
    });
  });

  it('re-reads the library when a sync (or the wizard) changed the list', async () => {
    const db = await freshLibraryDb();
    await savePosts(db, series(2));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryFeed(feedQuery()), { wrapper });
    await waitFor(() => {
      expect(result.current.videos).toHaveLength(2);
    });

    await savePosts(db, [libraryVideo('fresh', { releaseDate: '2027-01-01T00:00:00.000Z' })]);
    await act(async () => {
      markLibraryChanged();
      await flush();
    });

    await waitFor(() => {
      expect(result.current.videos.map(idOf)).toEqual(['fresh', 'p0', 'p1']);
    });
  });

  it('does not re-read until the list changes', async () => {
    const db = await freshLibraryDb();
    await savePosts(db, series(2));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryFeed(feedQuery()), { wrapper });
    await waitFor(() => {
      expect(result.current.videos).toHaveLength(2);
    });

    await savePosts(db, [libraryVideo('fresh', { releaseDate: '2027-01-01T00:00:00.000Z' })]);
    await act(async () => {
      await flush(30);
    });

    expect(result.current.videos).toHaveLength(2);
  });
});

describe('useLibrarySyncStatus', () => {
  it('follows the sync status', async () => {
    const { result } = await renderHook(() => useLibrarySyncStatus());
    const before = result.current.version;

    await act(() => {
      markLibraryChanged();
    });

    expect(result.current.version).toBe(before + 1);
  });
});

describe('useLibraryPostCount', () => {
  it('counts the posts of the library, and again after a change', async () => {
    const db = await freshLibraryDb();
    await savePosts(db, series(3));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryPostCount(true), { wrapper });

    expect(result.current).toBeUndefined();
    await waitFor(() => {
      expect(result.current).toBe(3);
    });

    await savePosts(db, [libraryVideo('more')]);
    await act(async () => {
      markLibraryChanged();
      await flush();
    });
    await waitFor(() => {
      expect(result.current).toBe(4);
    });
  });

  it('is undefined, and leaves the library closed, while offline support is off', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryPostCount(false), { wrapper });
    await act(async () => {
      await flush(20);
    });

    expect(result.current).toBeUndefined();
    expect(mockSqlite.exists('offline-library.db')).toBe(false);
  });

  it('forgets the count when switched off', async () => {
    await savePosts(await freshLibraryDb(), series(3));
    const { wrapper } = setup();
    const { result, rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useLibraryPostCount(enabled),
      { wrapper, initialProps: { enabled: true } },
    );
    await waitFor(() => {
      expect(result.current).toBe(3);
    });

    await rerender({ enabled: false });

    expect(result.current).toBeUndefined();
  });
});

describe('useLibraryCreators', () => {
  it("is the session's creators, without reading the library", async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryCreators(), { wrapper });
    await act(async () => {
      await flush(20);
    });

    expect(result.current).toEqual([techCreator, gamingCreator]);
    expect(mockSqlite.exists('offline-library.db')).toBe(false);
  });

  it('falls back to the creators the library saved when the session has none', async () => {
    await saveCreators(await freshLibraryDb(), [gamingCreator, techCreator]);
    mockSession = { token: null, creators: undefined, offline: true };
    const { wrapper } = setup();
    const { result } = await renderHook(() => useLibraryCreators(), { wrapper });

    expect(result.current).toBeUndefined();
    await waitFor(() => {
      expect(result.current).toEqual([gamingCreator, techCreator]);
    });
  });

  it('prefers the session once it has creators', async () => {
    await saveCreators(await freshLibraryDb(), [gamingCreator]);
    mockSession = { token: null, creators: undefined, offline: true };
    const { wrapper } = setup();
    const { result, rerender } = await renderHook(() => useLibraryCreators(), { wrapper });
    await waitFor(() => {
      expect(result.current).toEqual([gamingCreator]);
    });

    mockSession = { token: 'tok', creators: [techCreator], offline: false };
    await rerender(undefined);

    expect(result.current).toEqual([techCreator]);
  });
});
