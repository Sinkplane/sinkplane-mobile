import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { useIsOffline } from '@/hooks/use-offline';
import { useSession } from '@/shared';
import {
  LibraryCounter,
  type CounterSnapshot,
  type CountStatus,
} from '@/utils/offline/library-counter';
import {
  estimateLibrary,
  postsInRange,
  type CreatorCount,
  type LibraryEstimate,
} from '@/utils/offline/library-estimate';
import type { OfflineLevel } from '@/utils/offline/offline-preferences';

export interface LibraryCount {
  readonly status: CountStatus;
  /** What the range holds so far (final once `status` is done). */
  readonly estimate: LibraryEstimate;
  /** Every creator's count, for saving the listed posts. */
  readonly counts: readonly CreatorCount[];
  readonly retry: () => void;
}

const IDLE: CounterSnapshot = { status: 'idle', counts: [] };
const noSubscription = (): (() => void) => () => undefined;
const idleSnapshot = (): CounterSnapshot => IDLE;

/** A counter for the session's creators (none until the session has a token and creators). */
function useCounter(): LibraryCounter | undefined {
  const { token, creators } = useSession();
  return useMemo(
    () =>
      token === null || token === undefined || creators === undefined
        ? undefined
        : new LibraryCounter(
            token,
            creators.map((creator) => creator.id),
          ),
    [token, creators],
  );
}

/**
 * Nothing to count without offline support. Before the session has its creators the count can't
 * start: offline that waits for a connection (idle); online the session is still loading, so the
 * count is as good as started.
 */
function statusOf(
  level: OfflineLevel,
  counter: LibraryCounter | undefined,
  { snapshot, offline }: { snapshot: CounterSnapshot; offline: boolean },
): CountStatus {
  if (level === 'none') {
    return 'idle';
  }
  if (counter === undefined) {
    return offline ? 'idle' : 'counting';
  }
  return snapshot.status;
}

/**
 * How many posts the chosen range holds and roughly how much space the chosen level needs.
 * Floatplane has no count endpoint, so this lists each creator's posts (the wizard saves them).
 */
export function useLibraryCount(level: OfflineLevel, since: string | null): LibraryCount {
  const counter = useCounter();
  const offline = useIsOffline();
  const [attempt, setAttempt] = useState(0);
  const snapshot = useSyncExternalStore(
    counter?.subscribe ?? noSubscription,
    counter?.getSnapshot ?? idleSnapshot,
  );
  useEffect(
    () => (level === 'none' || counter === undefined ? undefined : counter.count(since)),
    [counter, level, since, attempt],
  );
  const retry = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);
  const estimate = useMemo(
    () =>
      estimateLibrary(
        snapshot.counts.flatMap((count) => postsInRange(count, since)),
        level,
      ),
    [snapshot.counts, since, level],
  );
  return {
    status: statusOf(level, counter, { snapshot, offline }),
    estimate,
    counts: snapshot.counts,
    retry,
  };
}
