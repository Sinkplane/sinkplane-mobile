import { act, renderHook } from '@testing-library/react-native';
import { mockFileSystem } from '@test/mocks/expo-file-system';

import {
  PlayQueueProvider,
  PlayQueueStore,
  usePlayQueue,
  usePlayQueueStore,
} from '@/components/queue/PlayQueue';
import type { QueueItem } from '@/utils/play-queue';

const FILE = 'file:///document/play-queue.json';
const item = (id: string): QueueItem => ({ postId: id, title: `Video ${id}` });
const ids = (store: PlayQueueStore) => store.getSnapshot().items.map((queued) => queued.postId);
const saved = (): string[] =>
  (JSON.parse(mockFileSystem.files.get(FILE) ?? '[]') as QueueItem[]).map(
    (queued) => queued.postId,
  );

function filled(...queued: string[]): PlayQueueStore {
  return new PlayQueueStore(queued.map(item));
}

describe('PlayQueueStore', () => {
  it('starts empty, or with the given videos, and nothing loading', () => {
    expect(new PlayQueueStore().getSnapshot()).toEqual({ items: [], starting: null });
    expect(ids(filled('a', 'b'))).toEqual(['a', 'b']);
    expect(filled('a').getSnapshot().starting).toBeNull();
  });

  it('adds at the end (once), saves, and notifies', () => {
    const store = filled('a');
    const listener = jest.fn();
    store.subscribe(listener);
    store.add(item('b'));
    store.add(item('b'));
    expect(ids(store)).toEqual(['a', 'b']);
    expect(saved()).toEqual(['a', 'b']);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not save when the list did not change, but still notifies', () => {
    const store = filled('a');
    const listener = jest.fn();
    store.subscribe(listener);
    store.add(item('a'));
    expect(mockFileSystem.files.has(FILE)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops notifying a listener that unsubscribed', () => {
    const store = new PlayQueueStore();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.add(item('a'));
    expect(listener).not.toHaveBeenCalled();
  });

  it('knows which videos are queued', () => {
    const store = filled('a');
    expect(store.has('a')).toBe(true);
    expect(store.has('b')).toBe(false);
  });

  describe('remove', () => {
    it('removes a video and saves', () => {
      const store = filled('a', 'b');
      store.remove('a');
      expect(ids(store)).toEqual(['b']);
      expect(saved()).toEqual(['b']);
    });

    it('cancels the start of the video that is loading, leaving a different loading one alone', () => {
      const store = filled('a', 'b');
      store.play('a');
      store.remove('b');
      expect(store.getSnapshot().starting?.postId).toBe('a');
      store.remove('a');
      expect(store.getSnapshot()).toEqual({ items: [], starting: null });
    });

    it('does nothing for a video that is neither queued nor loading (no save, no notification)', () => {
      const store = filled('a');
      const listener = jest.fn();
      store.subscribe(listener);
      store.remove('zzz');
      expect(listener).not.toHaveBeenCalled();
      expect(mockFileSystem.files.has(FILE)).toBe(false);
      expect(ids(store)).toEqual(['a']);
    });
  });

  it('moves a video and saves', () => {
    const store = filled('a', 'b', 'c');
    store.move('c', 'top');
    expect(ids(store)).toEqual(['c', 'a', 'b']);
    expect(saved()).toEqual(['c', 'a', 'b']);
  });

  it('clears the list, cancels a video that is loading, and deletes the saved file', () => {
    const store = filled('a', 'b');
    store.add(item('c'));
    store.play('a');
    expect(saved()).toEqual(['a', 'b', 'c']);
    store.clear();
    expect(store.getSnapshot()).toEqual({ items: [], starting: null });
    expect(mockFileSystem.files.has(FILE)).toBe(false);
  });

  describe('play', () => {
    it('marks a queued video as the one being loaded, leaving it queued, without saving', () => {
      const store = filled('a', 'b');
      store.play('b');
      expect(store.getSnapshot().starting).toEqual(item('b'));
      expect(ids(store)).toEqual(['a', 'b']);
      expect(mockFileSystem.files.has(FILE)).toBe(false);
    });

    it('ignores a video that is not queued', () => {
      const store = filled('a');
      store.play('zzz');
      expect(store.getSnapshot().starting).toBeNull();
    });

    it('ignores another video while one is loading', () => {
      const store = filled('a', 'b');
      store.play('a');
      store.play('b');
      expect(store.getSnapshot().starting?.postId).toBe('a');
    });
  });

  describe('playNext', () => {
    it('loads the first queued video', () => {
      const store = filled('a', 'b');
      store.playNext();
      expect(store.getSnapshot().starting?.postId).toBe('a');
    });

    it('skips the video that is playing', () => {
      const store = filled('a', 'b');
      store.playNext('a');
      expect(store.getSnapshot().starting?.postId).toBe('b');
    });

    it('does nothing with an empty queue, or with only the playing video queued', () => {
      const store = filled('a');
      const listener = jest.fn();
      store.subscribe(listener);
      store.playNext('a');
      new PlayQueueStore().playNext();
      expect(listener).not.toHaveBeenCalled();
      expect(store.getSnapshot().starting).toBeNull();
    });
  });

  describe('finishStarting', () => {
    it('stops loading the video but keeps it queued, without saving', () => {
      const store = filled('a', 'b');
      store.play('a');
      store.finishStarting('a');
      expect(store.getSnapshot()).toEqual({ items: [item('a'), item('b')], starting: null });
      expect(mockFileSystem.files.has(FILE)).toBe(false);
    });

    it('ignores another video than the one loading', () => {
      const store = filled('a', 'b');
      store.play('a');
      const listener = jest.fn();
      store.subscribe(listener);
      store.finishStarting('b');
      expect(store.getSnapshot().starting?.postId).toBe('a');
      expect(listener).not.toHaveBeenCalled();
    });

    it('ignores a call while nothing is loading', () => {
      const store = filled('a');
      const listener = jest.fn();
      store.subscribe(listener);
      store.finishStarting('a');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  it('reset forgets the list, the loading video and the saved file', () => {
    const store = filled('a');
    store.add(item('b'));
    store.play('a');
    store.reset();
    expect(store.getSnapshot()).toEqual({ items: [], starting: null });
    expect(mockFileSystem.files.has(FILE)).toBe(false);
  });
});

describe('PlayQueueProvider', () => {
  /** The provider's store, with the session's state changeable from the test. */
  async function renderSession(initial: boolean) {
    const session = { signedIn: initial };
    const wrapper = ({ children }: Readonly<{ children: React.ReactNode }>) => (
      <PlayQueueProvider signedIn={session.signedIn}>{children}</PlayQueueProvider>
    );
    const { result, rerender } = await renderHook(() => usePlayQueueStore(), { wrapper });
    return {
      result,
      setSignedIn: async (signedIn: boolean) => {
        session.signedIn = signedIn;
        await rerender({});
      },
    };
  }

  const wrapperFor = (signedIn: boolean) =>
    function Wrapper({ children }: Readonly<{ children: React.ReactNode }>) {
      return <PlayQueueProvider signedIn={signedIn}>{children}</PlayQueueProvider>;
    };

  it('loads the saved queue', async () => {
    mockFileSystem.files.set(FILE, JSON.stringify([item('a'), item('b')]));
    const { result } = await renderHook(() => usePlayQueue(), { wrapper: wrapperFor(true) });
    expect(result.current.items.map((queued) => queued.postId)).toEqual(['a', 'b']);
  });

  it('shares one store with every consumer', async () => {
    const { result } = await renderHook(
      () => ({ store: usePlayQueueStore(), state: usePlayQueue() }),
      { wrapper: wrapperFor(true) },
    );
    await act(() => {
      result.current.store.add(item('a'));
    });
    expect(result.current.state.items).toEqual([item('a')]);
  });

  it('clears the queue (and its file) when the session ends', async () => {
    mockFileSystem.files.set(FILE, JSON.stringify([item('a')]));
    const { result, setSignedIn } = await renderSession(true);
    expect(result.current.getSnapshot().items).toHaveLength(1);

    await setSignedIn(false);
    expect(result.current.getSnapshot().items).toEqual([]);
    expect(mockFileSystem.files.has(FILE)).toBe(false);
  });

  it('keeps the queue on a launch that starts signed out and stays so', async () => {
    mockFileSystem.files.set(FILE, JSON.stringify([item('a')]));
    const { result, rerender } = await renderHook(() => usePlayQueue(), {
      wrapper: wrapperFor(false),
    });
    await rerender({});
    expect(result.current.items).toHaveLength(1);
    expect(mockFileSystem.files.has(FILE)).toBe(true);
  });

  it('keeps the queue while the session loads and then signs in', async () => {
    mockFileSystem.files.set(FILE, JSON.stringify([item('a')]));
    const { result, setSignedIn } = await renderSession(false);
    await setSignedIn(true);
    expect(result.current.getSnapshot().items).toHaveLength(1);
  });
});

describe('usePlayQueueStore without a provider', () => {
  it('gives an empty store of its own, the same one on every render', async () => {
    const { result, rerender } = await renderHook(() => usePlayQueueStore());
    const first = result.current;
    expect(first.getSnapshot().items).toEqual([]);
    await rerender({});
    expect(result.current).toBe(first);
  });
});
