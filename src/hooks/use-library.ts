import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';

import { useNetworkAvailable } from '@/hooks/use-offline';
import { useSession, type Creator, type Video } from '@/shared';
import {
  clearLibrary,
  getLibrarySyncStatus,
  subscribeLibrarySync,
  syncLibrary,
  type LibrarySyncStatus,
} from '@/utils/offline/library-sync-runner';
import { offlineDb } from '@/utils/offline/offline-db';
import type { OfflinePreferences } from '@/utils/offline/offline-preferences';
import {
  countPosts,
  listPosts,
  readCreators,
  type LibraryQuery,
} from '@/utils/offline/offline-posts';

/** Posts per page of the library list. */
const LIBRARY_LIST_PAGE = 20;

const LIBRARY_KEY = 'offline-library';

/** Forgets every library query's cached result (the library was deleted). */
function removeLibraryQueries(client: QueryClient): void {
  client.removeQueries({ queryKey: [LIBRARY_KEY] });
}

export function useLibrarySyncStatus(): LibrarySyncStatus {
  return useSyncExternalStore(subscribeLibrarySync, getLibrarySyncStatus);
}

/** Re-reads every library query whenever a sync (or the wizard) changed the list. */
function useRereadOnChange(): void {
  const client = useQueryClient();
  const { version } = useLibrarySyncStatus();
  const seen = useRef(version);
  useEffect(() => {
    if (version !== seen.current) {
      seen.current = version;
      void client.invalidateQueries({ queryKey: [LIBRARY_KEY] });
    }
  }, [client, version]);
}

export type LibraryFeedQuery = Omit<LibraryQuery, 'limit' | 'offset'>;

export type LibraryFeed = UseInfiniteQueryResult<InfiniteData<Video[], number>> & {
  videos: Video[];
};

const nextOffset = (lastPage: Video[], pages: Video[][]): number | undefined =>
  lastPage.length < LIBRARY_LIST_PAGE ? undefined : pages.length * LIBRARY_LIST_PAGE;

/** The library's posts for the list (filtered, searched and sorted locally), page by page. */
export function useLibraryFeed(query: LibraryFeedQuery): LibraryFeed {
  useRereadOnChange();
  const feed = useInfiniteQuery<Video[], Error, InfiniteData<Video[], number>, QueryKey, number>({
    queryKey: [LIBRARY_KEY, 'feed', query],
    queryFn: async ({ pageParam }) =>
      listPosts(await offlineDb(), { ...query, limit: LIBRARY_LIST_PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
  });
  const pages = feed.data?.pages;
  const videos = useMemo(() => pages?.flat() ?? [], [pages]);
  return { ...feed, videos };
}

/** How many posts the library holds (undefined while counting, or with offline support off). */
export function useLibraryPostCount(enabled: boolean): number | undefined {
  useRereadOnChange();
  const { data } = useQuery({
    queryKey: [LIBRARY_KEY, 'count'],
    queryFn: async () => countPosts(await offlineDb()),
    enabled,
  });
  return enabled ? data : undefined;
}

/** The subscribed creators: the session's, else (offline launch) the ones the library saved. */
export function useLibraryCreators(): Creator[] | undefined {
  const { creators } = useSession();
  const saved = useQuery({
    queryKey: [LIBRARY_KEY, 'creators'],
    queryFn: async () => readCreators(await offlineDb()),
    enabled: creators === undefined,
  });
  return creators ?? saved.data;
}

/**
 * Syncs the library while the list is showing and Floatplane can be reached: when the list gains
 * focus, and when the connection comes back. Returns a sync trigger for pull-to-refresh.
 */
export function useSyncLibraryOnFocus(preferences: OfflinePreferences): () => void {
  const { token, creators, offline } = useSession();
  const available = useNetworkAvailable();
  const sync = useCallback(() => {
    if (token !== null && token !== undefined && token !== '' && creators !== undefined) {
      void syncLibrary({ token, preferences, creators });
    }
  }, [token, creators, preferences]);
  const canSync = available && !offline;
  useFocusEffect(
    useCallback(() => {
      if (canSync) {
        sync();
      }
    }, [canSync, sync]),
  );
  return sync;
}

/**
 * Signing out (a signed-in session ending, not a launch still loading it) deletes the library: it
 * holds the account's reactions.
 */
export function useClearLibraryOnSignOut(signedIn: boolean): void {
  const client = useQueryClient();
  const wasSignedIn = useRef(signedIn);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      // The cached reads hold the account's posts and reactions too.
      removeLibraryQueries(client);
      void clearLibrary();
    }
    wasSignedIn.current = signedIn;
  }, [signedIn, client]);
}
