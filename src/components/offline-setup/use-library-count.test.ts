import { act, renderHook } from '@testing-library/react-native';

import { useLibraryCount } from '@/components/offline-setup/use-library-count';
import { LibraryCounter, type CounterSnapshot } from '@/utils/offline/library-counter';
import { estimateLibrary } from '@/utils/offline/library-estimate';
import { libraryVideo } from '@test/library-helpers';

const mockSession: { token: string | null | undefined; creators: { id: string }[] | undefined } = {
  token: 'tok',
  creators: [{ id: 'c1' }, { id: 'c2' }],
};
const mockOffline = jest.fn(() => false);
jest.mock('@/hooks/use-offline', () => ({ useIsOffline: () => mockOffline() }));
jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => mockSession,
}));

interface FakeCounter {
  readonly token: string;
  readonly ids: readonly string[];
  readonly cancel: jest.Mock;
  readonly counted: (string | null)[];
  readonly publish: (snapshot: CounterSnapshot) => Promise<void>;
}
const counters: FakeCounter[] = [];

jest.mock('@/utils/offline/library-counter');
const MockCounter = jest.mocked(LibraryCounter);

/** A counter the test drives: it records what it is asked and publishes the snapshots it is given. */
function fakeCounter(token: string, ids: readonly string[]): LibraryCounter {
  let snapshot: CounterSnapshot = { status: 'idle', counts: [] };
  const listeners = new Set<() => void>();
  const fake: FakeCounter = {
    token,
    ids,
    cancel: jest.fn(),
    counted: [],
    publish: async (next) => {
      snapshot = next;
      await act(() => {
        listeners.forEach((listener) => {
          listener();
        });
      });
    },
  };
  counters.push(fake);
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    count: (since: string | null) => {
      fake.counted.push(since);
      return fake.cancel;
    },
  } as unknown as LibraryCounter;
}

function counter(index: number): FakeCounter {
  const found = counters[index];
  if (found === undefined) {
    throw new Error(`No counter #${String(index)} was created`);
  }
  return found;
}

const SINCE = '2026-01-01T00:00:00.000Z';
const inside = libraryVideo('in', { releaseDate: '2026-03-01T00:00:00.000Z' });
const outside = libraryVideo('out', { releaseDate: '2025-03-01T00:00:00.000Z' });

beforeEach(() => {
  counters.length = 0;
  MockCounter.mockReset().mockImplementation(fakeCounter);
  mockSession.token = 'tok';
  mockSession.creators = [{ id: 'c1' }, { id: 'c2' }];
  mockOffline.mockReturnValue(false);
});

describe('useLibraryCount', () => {
  it('counts the session’s creators back to the start date', async () => {
    const { result } = await renderHook(() => useLibraryCount('metadata', SINCE));
    expect(counters).toHaveLength(1);
    expect(counter(0)).toMatchObject({ token: 'tok', ids: ['c1', 'c2'], counted: [SINCE] });
    expect(result.current.status).toBe('idle');
    expect(result.current.counts).toEqual([]);
    expect(result.current.estimate).toEqual({ posts: 0, bytes: 0 });
  });

  it('counts everything for a null start date', async () => {
    await renderHook(() => useLibraryCount('metadata', null));
    expect(counter(0).counted).toEqual([null]);
  });

  it('follows the counter: status, counts, and the estimate of posts inside the range', async () => {
    const { result } = await renderHook(() => useLibraryCount('comments', SINCE));
    const counts = [
      { creatorId: 'c1', posts: [inside, outside], complete: false },
      { creatorId: 'c2', posts: [], complete: true },
    ];
    await counter(0).publish({ status: 'counting', counts });
    expect(result.current.status).toBe('counting');
    expect(result.current.counts).toBe(counts);
    expect(result.current.estimate).toEqual(estimateLibrary([inside], 'comments'));
    expect(result.current.estimate.posts).toBe(1);

    await counter(0).publish({ status: 'done', counts });
    expect(result.current.status).toBe('done');
  });

  it('estimates by level', async () => {
    const videos = { ...inside, comments: 50 };
    const counts = [{ creatorId: 'c1', posts: [videos], complete: true }];
    const metadata = await renderHook(() => useLibraryCount('metadata', SINCE));
    await counter(0).publish({ status: 'done', counts });
    const comments = await renderHook(() => useLibraryCount('comments', SINCE));
    await counter(1).publish({ status: 'done', counts });
    expect(comments.result.current.estimate.bytes).toBeGreaterThan(
      metadata.result.current.estimate.bytes,
    );
  });

  it('does not count with no level, and reports idle whatever the counter says', async () => {
    const { result } = await renderHook(() => useLibraryCount('none', SINCE));
    expect(counter(0).counted).toEqual([]);
    await counter(0).publish({
      status: 'done',
      counts: [{ creatorId: 'c1', posts: [inside], complete: true }],
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.estimate).toEqual({ posts: 0, bytes: 0 });
  });

  it.each([
    ['no token yet', null, [{ id: 'c1' }]],
    ['no token (undefined)', undefined, [{ id: 'c1' }]],
    ['no creators yet', 'tok', undefined],
  ])(
    'has no counter with %s: counting while online (the session is loading)',
    async (_name, token, creators) => {
      mockSession.token = token;
      mockSession.creators = creators;
      const { result } = await renderHook(() => useLibraryCount('metadata', SINCE));
      expect(counters).toHaveLength(0);
      expect(result.current).toMatchObject({ status: 'counting', counts: [] });
    },
  );

  it('has no counter offline: idle (waiting for a connection)', async () => {
    mockOffline.mockReturnValue(true);
    mockSession.creators = undefined;
    const { result } = await renderHook(() => useLibraryCount('metadata', SINCE));
    expect(counters).toHaveLength(0);
    expect(result.current).toMatchObject({ status: 'idle', counts: [] });
  });

  it('reports idle with no level even without a counter', async () => {
    mockSession.creators = undefined;
    const { result } = await renderHook(() => useLibraryCount('none', SINCE));
    expect(result.current.status).toBe('idle');
  });

  it('counts again when the start date moves, cancelling the first count', async () => {
    let since: string | null = SINCE;
    const { rerender } = await renderHook(() => useLibraryCount('metadata', since));
    since = null;
    await rerender({});
    expect(counters).toHaveLength(1);
    expect(counter(0).counted).toEqual([SINCE, null]);
    expect(counter(0).cancel).toHaveBeenCalledTimes(1);
  });

  it('counts again when the level goes from none to a level', async () => {
    let level: 'none' | 'metadata' = 'none';
    const { rerender } = await renderHook(() => useLibraryCount(level, SINCE));
    level = 'metadata';
    await rerender({});
    expect(counter(0).counted).toEqual([SINCE]);
  });

  it('retry counts again', async () => {
    const { result } = await renderHook(() => useLibraryCount('metadata', SINCE));
    await act(() => {
      result.current.retry();
    });
    expect(counter(0).counted).toEqual([SINCE, SINCE]);
    expect(counter(0).cancel).toHaveBeenCalledTimes(1);
  });

  it('keeps retry stable and cancels the count on unmount', async () => {
    const { result, rerender, unmount } = await renderHook(() =>
      useLibraryCount('metadata', SINCE),
    );
    const { retry } = result.current;
    await rerender({});
    expect(result.current.retry).toBe(retry);
    await unmount();
    expect(counter(0).cancel).toHaveBeenCalledTimes(1);
  });

  it('starts a new counter when the creators change', async () => {
    const { rerender } = await renderHook(() => useLibraryCount('metadata', SINCE));
    mockSession.creators = [{ id: 'c3' }];
    await rerender({});
    expect(counters).toHaveLength(2);
    expect(counter(1).ids).toEqual(['c3']);
    expect(counter(1).counted).toEqual([SINCE]);
  });
});
