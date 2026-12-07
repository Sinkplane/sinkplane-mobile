import { useCallback, type ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';

import { useDownloadMenu } from '@/components/downloads/download-menus';
import { DownloadRow } from '@/components/downloads/DownloadRow';
import { TabList, TabScreen } from '@/components/tab-screen/TabList';
import { OfflineBanner, useOfflineRetry } from '@/components/videos/OfflineBanner';
import { useDownloadedVideos } from '@/hooks/use-video-download';
import { useThemeColor } from '@/shared';
import type { DownloadedVideo } from '@/utils/download-library';

function NoDownloads(): ReactElement {
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <Text testID="offline-downloads-empty" style={[styles.empty, { color: mutedColor }]}>
      {"You haven't downloaded any videos yet."}
    </Text>
  );
}

const DOWNLOADS_MESSAGE =
  "Here are the videos you've downloaded. To see all videos, check your connection or ";

/**
 * The Videos tab while offline (signed in, but Floatplane can't be reached): the downloaded
 * videos, which play from the device.
 */
export function OfflineDownloads(): ReactElement {
  const router = useRouter();
  const videos = useDownloadedVideos();
  const menu = useDownloadMenu();
  const { retrying, tryAgain } = useOfflineRetry();
  const renderCell = useCallback(
    (video: DownloadedVideo) => (
      <DownloadRow
        video={video}
        onPress={() => {
          router.push({ pathname: '/video/[id]', params: { id: video.postId } });
        }}
        onMore={menu.open}
      />
    ),
    [router, menu.open],
  );
  return (
    <TabScreen>
      <TabList
        testID="offline-downloads"
        data={videos}
        keyOf={(video) => video.postId}
        renderCell={renderCell}
        refreshing={retrying}
        onRefresh={tryAgain}
        header={
          <OfflineBanner
            message={DOWNLOADS_MESSAGE}
            retrying={retrying}
            onRetry={tryAgain}
            saveState={menu.saveState}
          />
        }
        empty={<NoDownloads />}
      />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  empty: {
    fontSize: 15,
    textAlign: 'center',
    marginTop: 48,
    paddingHorizontal: 24,
  },
});
