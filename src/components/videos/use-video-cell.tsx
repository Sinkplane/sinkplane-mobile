import { useCallback, useMemo, type ReactElement } from 'react';

import { canDownload } from '@/components/downloads/use-download-actions';
import { useOpenVideo } from '@/components/videos/use-open-video';
import { VideoListItem } from '@/components/videos/VideoListItem';
import { useGetVideoProgress, type Video } from '@/shared';

/** Saved watch progress (seconds) of the listed videos, by video id. */
function useProgressById(token: string | undefined, videos: Video[]): Map<string, number> {
  const videoIds = useMemo(() => videos.map((video) => video.id), [videos]);
  const { data: progressData } = useGetVideoProgress(token, videoIds);
  return useMemo(
    () => new Map(progressData?.map((progress) => [progress.id, progress.progress])),
    [progressData],
  );
}

export function useVideoCell(
  token: string | undefined,
  videos: Video[],
  openMenu: (video: Video) => void,
): (video: Video) => ReactElement {
  const progressById = useProgressById(token, videos);
  const openVideo = useOpenVideo();
  return useCallback(
    (video: Video) => (
      <VideoListItem
        video={video}
        progress={progressById.get(video.id)}
        onPress={openVideo}
        onLongPress={canDownload(video) ? openMenu : undefined}
      />
    ),
    [progressById, openVideo, openMenu],
  );
}
