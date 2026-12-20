/**
 * The play queue and playback stores a test renders under (`PlayQueueProvider` + `PlaybackProvider`):
 * mount `<CaptureStores />` inside both and read them from `stores` once the render is done.
 */
import { useEffect } from 'react';

import { usePlaybackStore, type PlaybackStore } from '@/components/player/PlaybackSession';
import { usePlayQueueStore, type PlayQueueStore } from '@/components/queue/PlayQueue';

export const stores = {} as { queue: PlayQueueStore; playback: PlaybackStore };

export function CaptureStores(): null {
  const queue = usePlayQueueStore();
  const playback = usePlaybackStore();
  useEffect(() => {
    stores.queue = queue;
    if (playback) {
      stores.playback = playback;
    }
  }, [queue, playback]);
  return null;
}
