import type { VideoSource } from 'expo-video';

import type { PlaybackMedia } from '@/components/player/PlaybackSession';
import { useIsOffline } from '@/hooks/use-offline';
import { useResumePosition, type ResumePosition } from '@/hooks/use-resume-position';
import { useDownloadedVideo } from '@/hooks/use-video-download';
import { useGetVideoDelivery, useGetVideoPost, useSession } from '@/shared';
import type { DownloadedVideo } from '@/utils/download-library';
import type { QueueItem } from '@/utils/play-queue';
import {
  buildVideoSource,
  downloadedVideoSource,
  getStreamUrl,
  videoPlaybackKey,
} from '@/utils/stream-source';

/** A queued video's playback, once everything it needs has loaded (or why it can't play). */
export type QueueSource =
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | { readonly status: 'ready'; readonly media: PlaybackMedia; readonly source: VideoSource };

const LOADING: QueueSource = { status: 'loading' };
const FAILED: QueueSource = { status: 'failed' };

type PostQuery = ReturnType<typeof useGetVideoPost>;
type DeliveryQuery = ReturnType<typeof useGetVideoDelivery>;

/** The post's first video attachment, as the post endpoint sends it (it can be missing). */
function attachmentGuid(post: PostQuery['data']): string | undefined {
  const attachments: readonly { readonly guid?: string }[] | null | undefined =
    post?.videoAttachments;
  return attachments?.[0]?.guid;
}

/** The post or its delivery failed, or the post has no video to stream. */
function noStream(post: PostQuery, delivery: DeliveryQuery): boolean {
  return (
    post.isError ||
    delivery.isError ||
    (post.data !== undefined && attachmentGuid(post.data) === undefined)
  );
}

/** The stream URL, `null` while it loads, `undefined` once it's clear there won't be one. */
function streamUrlOf(post: PostQuery, delivery: DeliveryQuery): string | null | undefined {
  if (noStream(post, delivery)) {
    return undefined;
  }
  return delivery.data === undefined ? null : (getStreamUrl(delivery.data) ?? undefined);
}

function mediaOf(
  item: QueueItem,
  downloaded: boolean,
  resumeAt: number | undefined,
): PlaybackMedia {
  const media: PlaybackMedia = {
    key: videoPlaybackKey(item.postId, downloaded),
    kind: 'video',
    id: item.postId,
    title: item.title,
    resumeAt,
  };
  if (item.channel !== undefined) {
    media.subtitle = item.channel;
  }
  if (item.thumbnailUrl !== undefined) {
    media.artwork = item.thumbnailUrl;
  }
  return media;
}

/** The stream, authenticated and labelled for the lock screen (`null` while it loads). */
function useStream(item: QueueItem, enabled: boolean) {
  const { token, tokenExpiration } = useSession();
  const apiToken = token ?? undefined;
  const expiration = tokenExpiration ?? undefined;
  const post = useGetVideoPost(apiToken, expiration, enabled ? item.postId : undefined);
  const delivery = useGetVideoDelivery(apiToken, expiration, attachmentGuid(post.data));
  const url = enabled ? streamUrlOf(post, delivery) : undefined;
  const source =
    typeof url === 'string'
      ? buildVideoSource(url, token, {
          title: item.title,
          artist: item.channel,
          artwork: item.thumbnailUrl,
        })
      : url;
  return { post: post.data, source, token };
}

interface Loaded {
  readonly download: DownloadedVideo | undefined;
  /** The stream's source: `null` while it loads, `undefined` when there is none (or no need). */
  readonly stream: VideoSource | null | undefined;
  readonly resume: ResumePosition;
}

function queueSourceOf(item: QueueItem, { download, stream, resume }: Loaded): QueueSource {
  if (download !== undefined) {
    return resume.ready
      ? {
          status: 'ready',
          media: mediaOf(item, true, resume.seconds),
          source: downloadedVideoSource(download),
        }
      : LOADING;
  }
  if (stream === undefined) {
    return FAILED;
  }
  return stream === null || !resume.ready
    ? LOADING
    : { status: 'ready', media: mediaOf(item, false, resume.seconds), source: stream };
}

/**
 * What a queued video needs to start in the mini player, like the video page loads it: a download
 * plays from its file, anything else streams (offline it can't). The saved position is looked up
 * first, since the player only reads it when it starts.
 */
export function useQueueSource(item: QueueItem): QueueSource {
  const download = useDownloadedVideo(item.postId);
  const offline = useIsOffline();
  const stream = useStream(item, download === undefined && !offline);
  const resume = useResumePosition(offline ? undefined : stream.token, item.postId, stream.post);
  return queueSourceOf(item, { download, stream: stream.source, resume });
}
