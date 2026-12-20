import type { ReactElement } from 'react';
import { Alert } from 'react-native';
import { act, render } from '@testing-library/react-native';
import {
  item,
  lastPlayer,
  openPage,
  queueAndPlay,
  ready,
  session,
  starting,
} from '@test/queue-playback-helpers';
import { CaptureStores, stores } from '@test/queue-stores';
import { spyOnAlert } from '@test/alert';

import { PlaybackProvider } from '@/components/player/PlaybackSession';
import { PlayQueueProvider } from '@/components/queue/PlayQueue';
import { QueuePlayback } from '@/components/queue/QueuePlayback';
import type { QueueSource } from '@/components/queue/use-queue-source';
import type { QueueItem } from '@/utils/play-queue';

const mockReplace = jest.fn();
let mockPathname = '/';
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => mockPathname,
}));

let mockRate: number | null = 1;
jest.mock('@/components/player/use-playback-speed', () => ({
  useSavedPlaybackRate: () => mockRate,
}));

let mockLoaded: QueueSource = { status: 'loading' };
const mockUseQueueSource = jest.fn();
jest.mock('@/components/queue/use-queue-source', () => ({
  useQueueSource: (item: QueueItem) => {
    mockUseQueueSource(item);
    return mockLoaded;
  },
}));

const app = (): ReactElement => (
  <PlaybackProvider>
    <PlayQueueProvider signedIn>
      <CaptureStores />
      <QueuePlayback />
    </PlayQueueProvider>
  </PlaybackProvider>
);

beforeEach(() => {
  mockRate = 1;
  mockPathname = '/';
  mockLoaded = { status: 'loading' };
  mockReplace.mockReset();
  mockUseQueueSource.mockReset();
  spyOnAlert(Alert);
});

/** Renders the app and queues `ids`, loading the first. */
async function startQueued(...ids: string[]) {
  await render(app());
  await queueAndPlay(...ids);
}

describe('a mini player video that ended with nothing else queued', () => {
  /** `a` plays in the mini player and reaches its end. */
  async function endAlone() {
    mockLoaded = ready('a');
    await startQueued('a');
    const player = lastPlayer();
    mockLoaded = ready('b');
    await act(() => {
      player.emit('playToEnd');
    });
    return player;
  }

  it('starts the next video added right away', async () => {
    await endAlone();
    expect(starting()).toBeUndefined();
    await act(() => {
      stores.queue.add(item('b'));
    });
    expect(session()?.media.id).toBe('b');
  });

  it('does it once: later additions only wait in line', async () => {
    await endAlone();
    mockLoaded = { status: 'loading' };
    const playNext = jest.spyOn(stores.queue, 'playNext');
    await act(() => {
      stores.queue.add(item('b'));
    });
    await act(() => {
      stores.queue.add(item('c'));
    });
    expect(playNext).toHaveBeenCalledTimes(1);
    expect(playNext).toHaveBeenCalledWith('a');
    expect(starting()).toBe('b');
  });

  it('only appends once the user replayed it', async () => {
    const player = await endAlone();
    await act(() => {
      player.emit('playingChange', { isPlaying: true });
    });
    await act(() => {
      stores.queue.add(item('b'));
    });
    expect(session()?.media.id).toBe('a');
    expect(starting()).toBeUndefined();
  });

  it('only appends once a page took the player over', async () => {
    const player = await endAlone();
    await act(() => {
      stores.playback.attach(player as never);
    });
    expect(session()?.minimized).toBe(false);
    await act(() => {
      stores.queue.add(item('b'));
    });
    expect(session()?.media.id).toBe('a');
    expect(starting()).toBeUndefined();
  });

  it('is not remembered for a video that ended with another queued (normal advance)', async () => {
    mockLoaded = ready('a');
    await startQueued('a', 'b');
    mockLoaded = { status: 'loading' };
    const playNext = jest.spyOn(stores.queue, 'playNext');
    await act(() => {
      lastPlayer().emit('playToEnd');
    });
    expect(playNext).toHaveBeenCalledTimes(1);
    await act(() => {
      stores.queue.add(item('c'));
    });
    expect(playNext).toHaveBeenCalledTimes(1);
  });

  it('is not remembered for a video that ended on its page', async () => {
    await render(app());
    const player = await openPage('a');
    await act(() => {
      player.emit('playToEnd');
    });
    await act(() => {
      stores.queue.add(item('b'));
    });
    expect(starting()).toBeUndefined();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
