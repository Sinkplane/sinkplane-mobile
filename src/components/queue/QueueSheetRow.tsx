import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';

import { SheetRow } from '@/components/downloads/SheetRow';
import {
  usePlaybackSession,
  usePlaybackStore,
  type PlaybackStore,
} from '@/components/player/PlaybackSession';
import { usePlayQueue, usePlayQueueStore, type PlayQueueStore } from '@/components/queue/PlayQueue';
import type { DownloadTarget } from '@/utils/download-target';
import { queueItemOf, type QueueItem } from '@/utils/play-queue';

/** Nothing queued (so nothing loading either) and nothing playing. */
function isIdle(queue: PlayQueueStore, playback: PlaybackStore | null): boolean {
  return queue.getSnapshot().items.length === 0 && (playback?.getSnapshot() ?? null) === null;
}

/**
 * Adds a video to the queue. With nothing playing and nothing queued it starts right away, in the
 * mini player; otherwise it plays after the videos queued before it.
 */
export function useAddToQueue(): (item: QueueItem) => void {
  const queue = usePlayQueueStore();
  const playback = usePlaybackStore();
  return (item) => {
    const idle = isIdle(queue, playback);
    queue.add(item);
    if (idle) {
      queue.play(item.postId);
    }
    AccessibilityInfo.announceForAccessibility(idle ? `Playing ${item.title}` : 'Added to queue');
  };
}

const ADD_ROW = { testID: 'queue-action-add', label: 'Add to queue' };
const REMOVE_ROW = { testID: 'queue-action-remove', label: 'Remove from queue' };

/**
 * The long-press sheet's queue action: "Add to queue", or "Remove from queue" once it's queued.
 * Not offered for the video that is playing. Pressing it runs `onDone` (the sheet closes).
 */
export function QueueSheetRow({
  target,
  onDone,
}: Readonly<{ target: DownloadTarget; onDone: () => void }>): ReactElement | null {
  const queue = usePlayQueueStore();
  const { items } = usePlayQueue();
  const media = usePlaybackSession()?.media;
  const add = useAddToQueue();
  if (media?.kind === 'video' && media.id === target.postId) {
    return null;
  }
  const queued = items.some((item) => item.postId === target.postId);
  const row = queued ? REMOVE_ROW : ADD_ROW;
  const toggle = () => {
    if (queued) {
      queue.remove(target.postId);
      AccessibilityInfo.announceForAccessibility('Removed from queue');
    } else {
      add(queueItemOf(target));
    }
    onDone();
  };
  return <SheetRow testID={row.testID} label={row.label} onPress={toggle} />;
}
