import { emptyCount, extendCount, type CreatorCount } from './library-estimate';

export type CountStatus = 'idle' | 'counting' | 'done' | 'error';

export interface CounterSnapshot {
  readonly status: CountStatus;
  /** Every creator's count so far, in the order the creators were given. */
  readonly counts: readonly CreatorCount[];
}

/**
 * Counts the wizard's range: lists every creator's posts (in parallel, page by page) back to a
 * start date. Counts are kept, so moving the date further back continues them; each new count
 * cancels the one before it. Subscribe with useSyncExternalStore.
 */
export class LibraryCounter {
  private readonly counts = new Map<string, CreatorCount>();
  private readonly listeners = new Set<() => void>();
  private snapshot: CounterSnapshot;

  constructor(
    private readonly token: string,
    private readonly creatorIds: readonly string[],
  ) {
    this.snapshot = { status: 'idle', counts: this.currentCounts() };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): CounterSnapshot => this.snapshot;

  /** Counts back to `since` (null: everything). Returns a cancel function. */
  count(since: string | null): () => void {
    const controller = new AbortController();
    const { signal } = controller;
    const onPage = (count: CreatorCount): void => {
      if (!signal.aborted) {
        this.counts.set(count.creatorId, count);
        this.publish(this.snapshot.status);
      }
    };
    this.publish('counting');
    Promise.all(
      this.creatorIds.map((id) =>
        extendCount(this.token, this.counts.get(id) ?? emptyCount(id), { since, signal, onPage }),
      ),
    ).then(
      () => {
        this.settle(signal, 'done');
      },
      () => {
        this.settle(signal, 'error');
      },
    );
    return () => {
      controller.abort();
    };
  }

  private settle(signal: AbortSignal, status: CountStatus): void {
    if (!signal.aborted) {
      this.publish(status);
    }
  }

  private currentCounts(): CreatorCount[] {
    return this.creatorIds.map((id) => this.counts.get(id) ?? emptyCount(id));
  }

  private publish(status: CountStatus): void {
    this.snapshot = { status, counts: this.currentCounts() };
    for (const listener of this.listeners) {
      listener();
    }
  }
}
