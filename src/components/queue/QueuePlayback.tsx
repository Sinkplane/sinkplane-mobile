import { useEffect, useEffectEvent, useRef, type ReactElement } from 'react';
import { Alert } from 'react-native';
import { useEventListener } from 'expo';
import { usePathname, useRouter } from 'expo-router';
import type { VideoPlayer } from 'expo-video';

import { isPlayerRoute } from '@/components/player/MiniPlayer';
import {
  usePlaybackSession,
  usePlaybackStore,
  type PlaybackMedia,
  type PlaybackStore,
} from '@/components/player/PlaybackSession';
import { applyPlayerSettings, setUpPlayer } from '@/components/player/player-settings';
import { useSavedPlaybackRate } from '@/components/player/use-playback-speed';
import { usePlayQueue, usePlayQueueStore } from '@/components/queue/PlayQueue';
import { useQueueSource } from '@/components/queue/use-queue-source';
import { nextItem, type QueueItem } from '@/utils/play-queue';

/** A player page is showing (or owns the playback): the queue must not take over from there. */
const pageIsPlaying = (playback: PlaybackStore, onPlayerPage: boolean): boolean =>
  onPlayerPage || playback.getSnapshot()?.minimized === false;

/** Tells the user a video couldn't start (`queued`: it stays in the queue). */
function alertCouldNotPlay(title: string | undefined, queued: boolean): void {
  Alert.alert(
    title === undefined ? "Couldn't play the video" : `Couldn't play “${title}”`,
    queued
      ? 'It stays in your queue. Check your connection and try again.'
      : 'Check your connection and try again.',
  );
}

/** The player setup every app player gets, at the speed picked in the speed menu. */
const setUpAt = (rate: number) => (player: VideoPlayer) => {
  setUpPlayer(player);
  applyPlayerSettings(player, { playbackRate: rate });
};

interface StartProps {
  readonly item: QueueItem;
  readonly onPlayerPage: boolean;
}

/** Loads one queued video and starts it in the mini player (or leaves it queued if it can't play). */
function StartQueuedVideo({ item, onPlayerPage }: StartProps): null {
  const queue = usePlayQueueStore();
  const playback = usePlaybackStore();
  const loaded = useQueueSource(item);
  const rate = useSavedPlaybackRate();
  const status = rate === null ? 'loading' : loaded.status;

  const settle = useEffectEvent(() => {
    queue.finishStarting(item.postId);
    if (loaded.status === 'failed') {
      alertCouldNotPlay(item.title, true);
    }
    if (loaded.status !== 'ready' || rate === null || playback === null) {
      return;
    }
    if (!pageIsPlaying(playback, onPlayerPage)) {
      playback.start(loaded.media, loaded.source, setUpAt(rate));
    }
  });
  useEffect(() => {
    if (onPlayerPage) {
      // A player page took over (the video opened by hand wins): drop this start.
      queue.finishStarting(item.postId);
    } else if (status !== 'loading') {
      settle();
    }
  }, [status, onPlayerPage, queue, item.postId]);
  return null;
}

/** `player` is the session's, showing in the mini player. */
function inMiniPlayer(playback: PlaybackStore | null, player: VideoPlayer): boolean {
  const session = playback?.getSnapshot();
  return session?.player === player && session.minimized;
}

interface SessionProps {
  readonly player: VideoPlayer;
  readonly media: PlaybackMedia;
}

/**
 * Takes the playing video off the queue once it plays (however it was started), and reports a
 * mini player whose video fails before it ever played (closing it: it would stay black).
 */
function LeaveQueueWhenPlaying({ player, media }: SessionProps): null {
  const queue = usePlayQueueStore();
  const playback = usePlaybackStore();
  const played = useRef(false);
  const onPlaying = () => {
    played.current = true;
    queue.remove(media.id);
  };
  const onError = () => {
    if (!played.current && inMiniPlayer(playback, player)) {
      alertCouldNotPlay(media.title, queue.has(media.id));
      playback?.close();
    }
  };
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (isPlaying) {
      onPlaying();
    }
  });
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error') {
      onError();
    }
  });
  // What the player reached before the listeners above were attached.
  const checkReached = useEffectEvent(() => {
    if (player.playing) {
      onPlaying();
    } else if (player.status === 'error') {
      onError();
    }
  });
  useEffect(() => {
    checkReached();
  }, [player]);
  return null;
}

/**
 * The mini player's video ended with nothing queued: the next video added plays right away (it
 * would otherwise wait behind a finished video until Next). Replaying the video cancels that.
 */
function useContinueWhenAdded({ player, media }: SessionProps): (ranOut: boolean) => void {
  const queue = usePlayQueueStore();
  const playback = usePlaybackStore();
  const ranOut = useRef(false);
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (isPlaying) {
      ranOut.current = false;
    }
  });
  useEffect(
    () =>
      queue.subscribe(() => {
        const added = nextItem(queue.getSnapshot().items, media.id) !== undefined;
        if (ranOut.current && added && inMiniPlayer(playback, player)) {
          ranOut.current = false;
          queue.playNext(media.id);
        }
      }),
    [queue, playback, player, media.id],
  );
  return (value) => {
    ranOut.current = value;
  };
}

/**
 * When the current video ends, the next queued one plays where it played: in the mini player, or
 * (on its page) on the next video's page, which replaces this one like a suggested video. Either
 * way the next video stays queued until it plays.
 */
function AdvanceOnEnd(props: SessionProps): null {
  const { player, media } = props;
  const queue = usePlayQueueStore();
  const playback = usePlaybackStore();
  const router = useRouter();
  const setRanOut = useContinueWhenAdded(props);
  useEventListener(player, 'playToEnd', () => {
    const session = playback?.getSnapshot();
    const next = nextItem(queue.getSnapshot().items, media.id);
    if (session?.player !== player) {
      return;
    }
    if (session.minimized) {
      setRanOut(next === undefined);
      queue.playNext(media.id);
    } else if (next !== undefined) {
      router.replace({ pathname: '/video/[id]', params: { id: next.postId } });
    }
  });
  return null;
}

/**
 * The play queue's playback (root layout, next to the mini player): starts the video the queue is
 * loading in the mini player, takes videos off the queue as they play, and plays the next queued
 * video when the current one ends.
 */
export function QueuePlayback(): ReactElement {
  const { starting } = usePlayQueue();
  const session = usePlaybackSession();
  const onPlayerPage = isPlayerRoute(usePathname());
  const video = session?.media.kind === 'video' ? session : null;
  return (
    <>
      {starting === null ? null : (
        <StartQueuedVideo key={starting.postId} item={starting} onPlayerPage={onPlayerPage} />
      )}
      {video === null ? null : (
        <>
          <LeaveQueueWhenPlaying key={video.media.key} player={video.player} media={video.media} />
          <AdvanceOnEnd
            key={`advance:${video.media.key}`}
            player={video.player}
            media={video.media}
          />
        </>
      )}
    </>
  );
}
