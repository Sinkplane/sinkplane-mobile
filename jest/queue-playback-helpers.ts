/**
 * Shared bits of the `QueuePlayback` tests: queue items and playback media, reading the captured
 * stores (`@test/queue-stores`), and starting / showing videos the way the app does.
 */
import { act } from '@testing-library/react-native';
import { stores } from '@test/queue-stores';
import { mockVideoPlayerState, type MockVideoPlayer } from '@test/mocks/expo-video';

import type { PlaybackMedia, PlaybackSession } from '@/components/player/PlaybackSession';
import type { QueueSource } from '@/components/queue/use-queue-source';
import type { QueueItem } from '@/utils/play-queue';

export const SOURCE = { uri: 'https://edge.floatplane.test/a.m3u8' };
export const STAYS_QUEUED = 'It stays in your queue. Check your connection and try again.';

export const item = (id: string): QueueItem => ({ postId: id, title: `Video ${id}` });

/** Media for video `id`, titled "Video <id>" (`null`: untitled). */
export const media = (id: string, title: string | null = `Video ${id}`): PlaybackMedia => ({
  key: `video:${id}`,
  kind: 'video',
  id,
  ...(title === null ? {} : { title }),
});

export const ready = (id: string, title?: string | null): QueueSource => ({
  status: 'ready',
  media: media(id, title),
  source: SOURCE,
});

export const queued = (): string[] => stores.queue.getSnapshot().items.map((entry) => entry.postId);
export const starting = (): string | undefined => stores.queue.getSnapshot().starting?.postId;
export const session = (): PlaybackSession | null => stores.playback.getSnapshot();
export const lastPlayer = (): MockVideoPlayer => mockVideoPlayerState.lastPlayer();

/** Queue `ids` and start loading the first one (whatever the loaded source says it is). */
export async function queueAndPlay(...ids: string[]): Promise<void> {
  await act(() => {
    for (const id of ids) {
      stores.queue.add(item(id));
    }
    const [first] = ids;
    if (first !== undefined) {
      stores.queue.play(first);
    }
  });
}

/** Shows `id` on a player page (a session that isn't minimized). */
export async function openPage(id: string): Promise<MockVideoPlayer> {
  await act(() => {
    const { player } = stores.playback.acquire(media(id), SOURCE);
    stores.playback.attach(player);
  });
  return lastPlayer();
}
