import type { ReactElement } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { DownloadSheets } from '@/components/downloads/DownloadActionSheet';
import { useDownloadActions } from '@/components/downloads/use-download-actions';
import { TabList, TabScreen } from '@/components/tab-screen/TabList';
import { FeedEmpty } from '@/components/videos/FeedEmpty';
import { FeedStateControls } from '@/components/videos/FeedStateControls';
import { OfflineBanner, useOfflineRetry } from '@/components/videos/OfflineBanner';
import { OfflineDownloads } from '@/components/videos/OfflineDownloads';
import { useFeedState, type FeedState } from '@/components/videos/use-feed-state';
import { useVideoCell } from '@/components/videos/use-video-cell';
import {
  useLibraryCreators,
  useLibraryFeed,
  useLibrarySyncStatus,
  useSyncLibraryOnFocus,
} from '@/hooks/use-library';
import { useIsOffline } from '@/hooks/use-offline';
import { useSession, useThemeColor } from '@/shared';
import type { LibrarySyncStatus } from '@/utils/offline/library-sync-runner';
import type { OfflinePreferences } from '@/utils/offline/offline-preferences';

const LIBRARY_MESSAGE =
  "Here's your offline library. It's read-only until you're back online. To get new videos, check your connection or ";

/** The banner while offline; it also retries the session when the connection comes back. */
function LibraryOfflineBanner(): ReactElement {
  const { retrying, tryAgain } = useOfflineRetry();
  return <OfflineBanner message={LIBRARY_MESSAGE} retrying={retrying} onRetry={tryAgain} />;
}

function syncText({ running, pending, error }: LibrarySyncStatus): string | undefined {
  if (running) {
    return pending > 0
      ? `Updating your offline library: ${pending.toLocaleString('en-US')} posts to go…`
      : 'Updating your offline library…';
  }
  return error === undefined ? undefined : "Couldn't update your offline library. Pull to retry.";
}

/** One line about the library sync while it runs (or why it stopped). */
function LibrarySyncLine(): ReactElement | undefined {
  const mutedColor = useThemeColor({}, 'icon');
  const text = syncText(useLibrarySyncStatus());
  return text === undefined ? undefined : (
    <Text testID="library-sync-status" style={[styles.syncLine, { color: mutedColor }]}>
      {text}
    </Text>
  );
}

interface LibraryListProps {
  readonly state: FeedState;
  readonly offline: boolean;
  readonly onSync: () => void;
}

/** The list's data: the library's posts for the current creator / channel / search / sort. */
function useLibraryList(state: FeedState, offline: boolean) {
  const { token } = useSession();
  const feed = useLibraryFeed({
    creatorIds: state.selection.creatorIds,
    channel: state.selection.channelId,
    search: state.search.search,
    sort: state.sort,
  });
  const { running } = useLibrarySyncStatus();
  const menu = useDownloadActions();
  // Watch progress comes from Floatplane, so only online.
  const renderCell = useVideoCell(
    offline ? undefined : (token ?? undefined),
    feed.videos,
    menu.openMenu,
  );
  // An empty library while the first sync runs is still loading, not "no videos".
  const loading = feed.isLoading || (running && feed.videos.length === 0);
  return { feed, menu, renderCell, loading };
}

function LibraryList({ state, offline, onSync }: LibraryListProps): ReactElement {
  const { retry } = useSession();
  const { feed, menu, renderCell, loading } = useLibraryList(state, offline);
  return (
    <>
      <TabList
        testID="videos-list"
        data={feed.videos}
        keyOf={(video) => video.id}
        renderCell={renderCell}
        refreshing={false}
        onRefresh={offline ? () => void retry() : onSync}
        paging={feed}
        header={offline ? <LibraryOfflineBanner /> : <LibrarySyncLine />}
        empty={<FeedEmpty isLoading={loading} error={feed.error} search={state.search.search} />}
      />
      <DownloadSheets actions={menu} playOnTv queue />
    </>
  );
}

/**
 * The Videos tab with offline support: the offline library, filtered and searched on the device.
 * Online, it syncs new posts whenever the tab shows; offline, a banner says so and it's read-only.
 */
export function LibraryVideos({
  preferences,
}: Readonly<{ preferences: OfflinePreferences }>): ReactElement {
  const creators = useLibraryCreators();
  const offline = useIsOffline();
  const state = useFeedState(creators);
  const sync = useSyncLibraryOnFocus(preferences);
  const backgroundColor = useThemeColor({}, 'background');

  if (creators === undefined) {
    return offline ? (
      <OfflineDownloads />
    ) : (
      <View style={[styles.loading, { backgroundColor }]}>
        <ActivityIndicator testID="videos-loading" size="large" />
      </View>
    );
  }
  return (
    <TabScreen>
      <FeedStateControls creators={creators} state={state} />
      <LibraryList state={state} offline={offline} onSync={sync} />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncLine: {
    fontSize: 13,
    marginBottom: 8,
  },
});
