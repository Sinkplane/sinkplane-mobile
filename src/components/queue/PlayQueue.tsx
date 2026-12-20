import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import {
  appendItem,
  moveItem,
  nextItem,
  readQueue,
  removeItem,
  writeQueue,
  type QueueItem,
  type QueueMove,
} from '@/utils/play-queue';

export interface PlayQueueState {
  /** Up next, in play order. */
  readonly items: readonly QueueItem[];
  /**
   * The queued video being loaded to play in the mini player (`QueuePlayback`). Like any queued
   * video it stays in `items` until it plays, so one that can't load is still queued.
   */
  readonly starting: QueueItem | null;
}

/**
 * The play queue: what plays after the current video (auto-advance, the mini player's Next, the
 * Queue tab). A video leaves it once it plays, however it was started. Every change to the list is
 * saved (`writeQueue`); `starting` isn't.
 */
export class PlayQueueStore {
  private state: PlayQueueState;
  private readonly listeners = new Set<() => void>();

  constructor(items: readonly QueueItem[] = []) {
    this.state = { items, starting: null };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PlayQueueState => this.state;

  private update(next: Partial<PlayQueueState>): void {
    const items = next.items ?? this.state.items;
    if (items !== this.state.items) {
      writeQueue(items);
    }
    this.state = { ...this.state, ...next, items };
    for (const listener of this.listeners) {
      listener();
    }
  }

  has(postId: string): boolean {
    return this.state.items.some((item) => item.postId === postId);
  }

  add(item: QueueItem): void {
    this.update({ items: appendItem(this.state.items, item) });
  }

  /** Takes `postId` off the queue, cancelling its start if it is loading. */
  remove(postId: string): void {
    const starting = this.state.starting?.postId === postId ? null : this.state.starting;
    if (this.has(postId) || starting !== this.state.starting) {
      this.update({ items: removeItem(this.state.items, postId), starting });
    }
  }

  move(postId: string, move: QueueMove): void {
    this.update({ items: moveItem(this.state.items, postId, move) });
  }

  /** Empties the queue, cancelling a start that is still loading (what's playing keeps playing). */
  clear(): void {
    this.update({ items: [], starting: null });
  }

  /** Starts loading queued `postId` to play it now (ignored while another one loads). */
  play(postId: string): void {
    const item = this.state.items.find((queued) => queued.postId === postId);
    if (item !== undefined && this.state.starting === null) {
      this.update({ starting: item });
    }
  }

  /** Plays the first queued video other than `currentId` (the one playing), if any. */
  playNext(currentId?: string): void {
    const next = nextItem(this.state.items, currentId);
    if (next !== undefined) {
      this.play(next.postId);
    }
  }

  /**
   * The video being loaded got its player, or couldn't load. Either way it stays queued: it leaves
   * the queue once it actually plays (`QueuePlayback`), so one whose stream then fails isn't lost.
   */
  finishStarting(postId: string): void {
    if (this.state.starting?.postId === postId) {
      this.update({ starting: null });
    }
  }

  /** Sign-out: forget the queue (and its file). */
  reset(): void {
    this.update({ items: [], starting: null });
  }
}

const PlayQueueContext = createContext<PlayQueueStore | null>(null);

/**
 * The app's play queue (root layout), loaded from the saved one. A signed-in session ending (not a
 * launch that is still loading it) clears it, so the next account never sees this one's.
 */
export function PlayQueueProvider({
  signedIn,
  children,
}: Readonly<{ signedIn: boolean; children: ReactNode }>): React.JSX.Element {
  const [store] = useState(() => new PlayQueueStore(readQueue()));
  const wasSignedIn = useRef(signedIn);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      store.reset();
    }
    wasSignedIn.current = signedIn;
  }, [signedIn, store]);
  return <PlayQueueContext.Provider value={store}>{children}</PlayQueueContext.Provider>;
}

/** The app's play queue store (outside a `PlayQueueProvider`: an empty one of its own). */
export function usePlayQueueStore(): PlayQueueStore {
  const [own] = useState(() => new PlayQueueStore());
  return useContext(PlayQueueContext) ?? own;
}

/** The queue's state (re-renders on every change). */
export function usePlayQueue(): PlayQueueState {
  const store = usePlayQueueStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
