import { useCallback, type ReactElement } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { DownloadSheets } from '@/components/downloads/DownloadActionSheet';
import { useDownloadActions } from '@/components/downloads/use-download-actions';
import { TabList, TabScreen } from '@/components/tab-screen/TabList';
import { FeedEmpty } from '@/components/videos/FeedEmpty';
import { FeedStateControls } from '@/components/videos/FeedStateControls';
import { LibraryVideos } from '@/components/videos/LibraryVideos';
import { OfflineDownloads } from '@/components/videos/OfflineDownloads';
import { useFeedState } from '@/components/videos/use-feed-state';
import { useVideoCell } from '@/components/videos/use-video-cell';
import { useOfflinePreferences } from '@/hooks/use-offline-preferences';
import { useSubscriptionFeed, type SubscriptionFeedParams } from '@/hooks/use-subscription-feed';
import { useSession, useThemeColor, type AssDass } from '@/shared';
import { keepsLibrary } from '@/utils/offline/offline-preferences';

const PAGE_SIZE = 20;

function feedParams(
  base: Pick<SubscriptionFeedParams, 'creatorIds' | 'sort'>,
  channel: string | undefined,
  search: string | undefined,
): SubscriptionFeedParams {
  return {
    ...base,
    limit: PAGE_SIZE,
    ...(channel === undefined ? {} : { channel }),
    ...(search === undefined ? {} : { search }),
  };
}

function VideoFeed({
  token,
  creatorIds,
  channelId,
  search,
  sort,
}: Readonly<{
  token: string | undefined;
  creatorIds: string[];
  channelId: string | undefined;
  search: string | undefined;
  sort: AssDass;
}>): ReactElement {
  const feed = useSubscriptionFeed(token, feedParams({ creatorIds, sort }, channelId, search));
  const menu = useDownloadActions();
  const renderCell = useVideoCell(token, feed.videos, menu.openMenu);
  const { refetch } = feed;
  const onRefresh = useCallback(() => void refetch(), [refetch]);

  return (
    <>
      <TabList
        testID="videos-list"
        data={feed.videos}
        keyOf={(video) => video.id}
        renderCell={renderCell}
        refreshing={feed.isRefetching && !feed.isFetchingNextPage}
        onRefresh={onRefresh}
        paging={feed}
        empty={<FeedEmpty isLoading={feed.isLoading} error={feed.error} search={search} />}
      />
      <DownloadSheets actions={menu} playOnTv queue />
    </>
  );
}

/**
 * The session provider is still loading subscriptions/creators (it signs out when there are none,
 * so a signed-in user always ends up with creators), or couldn't for lack of network: then the
 * downloaded videos are shown instead.
 */
function NoCreatorsYet({ offline }: Readonly<{ offline: boolean }>): ReactElement {
  const backgroundColor = useThemeColor({}, 'background');
  if (offline) {
    return <OfflineDownloads />;
  }
  return (
    <View style={[styles.container, styles.center, { backgroundColor }]}>
      <ActivityIndicator testID="videos-loading" size="large" />
    </View>
  );
}

/** The Videos tab without offline support: Floatplane's feed, searched online. */
function OnlineVideos(): ReactElement {
  const { token, creators, offline } = useSession();
  const state = useFeedState(creators);

  if (!creators) {
    return <NoCreatorsYet offline={offline} />;
  }

  return (
    <TabScreen>
      <FeedStateControls creators={creators} state={state} />
      <VideoFeed
        token={token ?? undefined}
        creatorIds={state.selection.creatorIds}
        channelId={state.selection.channelId}
        search={state.search.search}
        sort={state.sort}
      />
    </TabScreen>
  );
}

/** With offline support the list comes from the offline library; without, from Floatplane. */
export default function Videos(): ReactElement {
  const preferences = useOfflinePreferences();
  if (preferences === undefined) {
    return <NoCreatorsYet offline={false} />;
  }
  return keepsLibrary(preferences) ? <LibraryVideos preferences={preferences} /> : <OnlineVideos />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
});
