import type { ReactElement } from 'react';
import { Alert } from 'react-native';
import { act, render } from '@testing-library/react-native';
import {
  item,
  lastPlayer,
  media,
  openPage,
  queueAndPlay,
  queued,
  ready,
  session,
  SOURCE,
  starting,
  STAYS_QUEUED,
} from '@test/queue-playback-helpers';
import { CaptureStores, stores } from '@test/queue-stores';
import { lastAlert, spyOnAlert } from '@test/alert';
import { mockVideoPlayerState } from '@test/mocks/expo-video';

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

let alertSpy: ReturnType<typeof spyOnAlert>;

beforeEach(() => {
  mockRate = 1;
  mockPathname = '/';
  mockLoaded = { status: 'loading' };
  mockReplace.mockReset();
  mockUseQueueSource.mockReset();
  alertSpy = spyOnAlert(Alert);
});

/** Renders the app and queues `ids`, loading the first. */
async function startQueued(...ids: string[]) {
  await render(app());
  await queueAndPlay(...ids);
}

describe('starting a queued video', () => {
  it('starts it in the mini player once it has loaded; it stays queued until it plays', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
      stores.queue.add(item('b'));
    });
    // Adding alone doesn't start anything: the queue loads what it's told to.
    expect(mockVideoPlayerState.players).toHaveLength(0);

    mockLoaded = ready('a');
    await act(() => {
      stores.queue.play('a');
    });

    expect(mockUseQueueSource).toHaveBeenCalledWith(item('a'));
    expect(session()).toMatchObject({ media: media('a'), minimized: true });
    expect(mockVideoPlayerState.players).toHaveLength(1);
    expect(lastPlayer().source).toBe(SOURCE);
    expect(queued()).toEqual(['a', 'b']);
    expect(starting()).toBeUndefined();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('waits while the video loads', async () => {
    await startQueued('a');
    expect(session()).toBeNull();
    expect(starting()).toBe('a');
    expect(queued()).toEqual(['a']);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('sets the player up like every app player, at the saved speed', async () => {
    mockRate = 1.5;
    mockLoaded = ready('a');
    await startQueued('a');
    const player = lastPlayer();
    expect(player.playbackRate).toBe(1.5);
    expect(player.timeUpdateEventInterval).toBe(0.5);
    expect(player.staysActiveInBackground).toBe(true);
    expect(player.showNowPlayingNotification).toBe(true);
  });

  it('keeps waiting for the saved speed even when the video has loaded', async () => {
    mockRate = null;
    mockLoaded = ready('a');
    await startQueued('a');
    expect(session()).toBeNull();
    expect(starting()).toBe('a');
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('says so when the video cannot load, and leaves it queued', async () => {
    mockLoaded = { status: 'failed' };
    await startQueued('a', 'b');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(lastAlert(alertSpy)).toMatchObject({
      title: "Couldn't play \u201CVideo a\u201D",
      message: STAYS_QUEUED,
    });
    expect(session()).toBeNull();
    expect(queued()).toEqual(['a', 'b']);
    expect(starting()).toBeUndefined();
  });

  it('does not take playback over while a player page is showing', async () => {
    mockPathname = '/video/other';
    mockLoaded = ready('a');
    await startQueued('a');
    expect(session()).toBeNull();
    expect(mockVideoPlayerState.players).toHaveLength(0);
    expect(queued()).toEqual(['a']);
    expect(starting()).toBeUndefined();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('does not take playback over from a page that opened while it loaded', async () => {
    mockLoaded = ready('a');
    await render(app());
    await openPage('page');
    await act(() => {
      stores.queue.add(item('a'));
      stores.queue.play('a');
    });
    expect(session()?.media.id).toBe('page');
    expect(session()?.minimized).toBe(false);
    expect(mockVideoPlayerState.players).toHaveLength(1);
    expect(queued()).toEqual(['a']);
    expect(starting()).toBeUndefined();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('replaces what plays in the mini player', async () => {
    mockLoaded = ready('a');
    await startQueued('a');
    const first = lastPlayer();
    mockLoaded = ready('b');
    await act(() => {
      stores.queue.add(item('b'));
      stores.queue.play('b');
    });
    expect(first.release).toHaveBeenCalled();
    expect(session()?.media.id).toBe('b');
  });

  it('stops loading a video that is removed or cleared meanwhile', async () => {
    await startQueued('a', 'b');
    expect(starting()).toBe('a');
    await act(() => {
      stores.queue.remove('a');
    });
    expect(starting()).toBeUndefined();

    await act(() => {
      stores.queue.play('b');
    });
    expect(starting()).toBe('b');
    await act(() => {
      stores.queue.clear();
    });
    expect(starting()).toBeUndefined();
    expect(session()).toBeNull();
  });
});

describe('leaving the queue', () => {
  it('a queued video leaves it once its player plays, not before', async () => {
    mockLoaded = ready('a');
    await startQueued('a', 'b');
    expect(queued()).toEqual(['a', 'b']);

    await act(() => {
      lastPlayer().setStatus('readyToPlay');
    });
    expect(queued()).toEqual(['a', 'b']);

    await act(() => {
      lastPlayer().play();
    });
    expect(queued()).toEqual(['b']);
  });

  it('a queued video opened by hand leaves it once its page plays it', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
      stores.queue.add(item('b'));
    });
    const player = await openPage('b');
    expect(queued()).toEqual(['a', 'b']);

    await act(() => {
      player.play();
    });
    expect(queued()).toEqual(['a']);
  });

  it('a video that is not queued playing changes nothing', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
    });
    const player = await openPage('other');
    await act(() => {
      player.play();
    });
    expect(queued()).toEqual(['a']);
  });

  it('pausing does not take the video off the queue', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
    });
    const player = await openPage('a');
    await act(() => {
      player.emit('playingChange', { isPlaying: false });
    });
    expect(queued()).toEqual(['a']);
  });
});

describe('a player page that opens while a video loads', () => {
  it('drops the start, and going back does not start it later', async () => {
    const view = await render(app());
    await queueAndPlay('b');
    expect(starting()).toBe('b');

    mockPathname = '/video/c';
    mockLoaded = ready('b');
    await view.rerender(app());
    expect(starting()).toBeUndefined();
    expect(session()).toBeNull();
    expect(queued()).toEqual(['b']);

    mockPathname = '/';
    await view.rerender(app());
    expect(session()).toBeNull();
    expect(mockVideoPlayerState.players).toHaveLength(0);
  });

  it('does not alert for a video that failed meanwhile', async () => {
    mockPathname = '/video/c';
    mockLoaded = { status: 'failed' };
    await startQueued('b');
    expect(starting()).toBeUndefined();
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
