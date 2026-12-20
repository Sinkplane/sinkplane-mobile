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
import type { MockVideoPlayer } from '@test/mocks/expo-video';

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

describe('a mini player video that fails before it plays', () => {
  async function failInMiniPlayer() {
    mockLoaded = ready('a');
    await startQueued('a');
    expect(session()?.minimized).toBe(true);
    return lastPlayer();
  }

  const fail = (player: MockVideoPlayer) =>
    act(() => {
      player.emit('statusChange', { status: 'error', error: { message: 'playlist' } });
    });

  it('says so, closes the tile and leaves the video queued', async () => {
    const player = await failInMiniPlayer();
    await fail(player);
    expect(lastAlert(alertSpy)).toMatchObject({
      title: "Couldn't play \u201CVideo a\u201D",
      message: STAYS_QUEUED,
    });
    expect(session()).toBeNull();
    expect(player.release).toHaveBeenCalled();
    expect(queued()).toEqual(['a']);
  });

  it('does not promise a place in the queue to a video that is not queued', async () => {
    const player = await failInMiniPlayer();
    await act(() => {
      stores.queue.remove('a');
    });
    await fail(player);
    expect(lastAlert(alertSpy)).toMatchObject({
      title: "Couldn't play \u201CVideo a\u201D",
      message: 'Check your connection and try again.',
    });
    expect(session()).toBeNull();
  });

  it('ignores other status changes', async () => {
    const player = await failInMiniPlayer();
    await act(() => {
      player.setStatus('loading');
      player.setStatus('readyToPlay');
    });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(session()).not.toBeNull();
  });

  it('ignores an error once the video has played', async () => {
    const player = await failInMiniPlayer();
    await act(() => {
      player.play();
    });
    await fail(player);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(session()).not.toBeNull();
  });

  it('ignores an error on a player page (the page shows its own)', async () => {
    await render(app());
    const player = await openPage('a');
    await fail(player);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(session()?.media.id).toBe('a');
  });
});

describe('a mini player video without a title that fails before it plays', () => {
  it('is reported without a title', async () => {
    mockLoaded = {
      status: 'ready',
      media: { key: 'video:a', kind: 'video', id: 'a' },
      source: SOURCE,
    };
    await startQueued('a');
    await act(() => {
      lastPlayer().emit('statusChange', { status: 'error', error: { message: 'playlist' } });
    });
    expect(lastAlert(alertSpy).title).toBe("Couldn't play the video");
    expect(session()).toBeNull();
  });
});

describe('when a video ends', () => {
  it('in the mini player: the next queued video starts loading there, skipping the one that ended', async () => {
    mockLoaded = ready('a');
    await startQueued('a', 'b', 'c');
    const player = lastPlayer();
    // `a` is still queued: it never reported playing.
    mockLoaded = ready('b');
    await act(() => {
      player.emit('playToEnd');
    });
    expect(session()?.media.id).toBe('b');
    expect(queued()).toEqual(['a', 'b', 'c']);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('in the mini player with nothing else queued: nothing starts', async () => {
    mockLoaded = ready('a');
    await startQueued('a');
    await act(() => {
      lastPlayer().emit('playToEnd');
    });
    expect(session()?.media.id).toBe('a');
    expect(starting()).toBeUndefined();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('on its page: the next one replaces the page and stays queued until it plays', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('b'));
      stores.queue.add(item('c'));
    });
    const player = await openPage('page');
    await act(() => {
      player.emit('playToEnd');
    });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/video/[id]', params: { id: 'b' } });
    expect(queued()).toEqual(['b', 'c']);
    expect(starting()).toBeUndefined();
  });

  it('on its page, it skips its own entry in the queue', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
      stores.queue.add(item('b'));
    });
    const player = await openPage('a');
    await act(() => {
      player.emit('playToEnd');
    });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/video/[id]', params: { id: 'b' } });
  });

  it('on its page with nothing else queued: stays', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
    });
    const player = await openPage('a');
    await act(() => {
      player.emit('playToEnd');
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('ignores a player that is no longer the current one', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('b'));
    });
    const player = await openPage('page');
    // Another video takes over, and the old player reports its end before the screen catches up.
    await act(() => {
      stores.playback.start(media('other'), SOURCE, jest.fn());
      player.emit('playToEnd');
    });
    expect(mockReplace).not.toHaveBeenCalled();
    expect(starting()).toBeUndefined();
  });

  it('does not advance after a livestream', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('b'));
      const { player } = stores.playback.acquire(
        { key: 'live:x', kind: 'live', id: 'x', title: 'Live' },
        SOURCE,
      );
      stores.playback.attach(player);
    });
    await act(() => {
      lastPlayer().emit('playToEnd');
    });
    expect(mockReplace).not.toHaveBeenCalled();
    expect(starting()).toBeUndefined();
  });
});

describe('what the player reached before the session was watched', () => {
  const playing = (player: unknown) => {
    Object.assign(player as MockVideoPlayer, { playing: true });
  };
  const failed = (player: unknown) => {
    Object.assign(player as MockVideoPlayer, { status: 'error' });
  };

  it('a video that already plays leaves the queue', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
      stores.playback.start(media('a'), SOURCE, playing);
    });
    expect(queued()).toEqual([]);
  });

  it('a video that already failed before it played is reported and closed', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
      stores.playback.start(media('a'), SOURCE, failed);
    });
    expect(lastAlert(alertSpy)).toMatchObject({
      title: "Couldn't play \u201CVideo a\u201D",
      message: STAYS_QUEUED,
    });
    expect(session()).toBeNull();
    expect(queued()).toEqual(['a']);
  });

  it('a video that is neither playing nor failed does nothing', async () => {
    await render(app());
    await act(() => {
      stores.queue.add(item('a'));
      stores.playback.start(media('a'), SOURCE, jest.fn());
    });
    expect(queued()).toEqual(['a']);
    expect(alertSpy).not.toHaveBeenCalled();
  });
});

describe('quick changes of a mini player video', () => {
  it('playing then pausing right away still takes it off the queue', async () => {
    mockLoaded = ready('a');
    await startQueued('a', 'b');
    await act(() => {
      lastPlayer().emit('playingChange', { isPlaying: true });
      lastPlayer().emit('playingChange', { isPlaying: false });
    });
    expect(queued()).toEqual(['b']);
  });

  it('an error after it played neither alerts nor closes', async () => {
    mockLoaded = ready('a');
    await startQueued('a');
    await act(() => {
      lastPlayer().emit('playingChange', { isPlaying: true });
      lastPlayer().emit('statusChange', { status: 'error', error: { message: 'x' } });
    });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(session()).not.toBeNull();
  });
});
