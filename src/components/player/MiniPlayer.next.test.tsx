import type { ReactElement } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CaptureStores, stores } from '@test/queue-stores';

import { MiniPlayer } from '@/components/player/MiniPlayer';
import { PlaybackProvider, type PlaybackMedia } from '@/components/player/PlaybackSession';
import { PlayQueueProvider } from '@/components/queue/PlayQueue';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/',
}));
jest.mock('@/shared', () => ({
  useSession: () => ({ token: 'token' }),
  useUpdateVideoProgress: () => ({ mutate: jest.fn() }),
}));

const VIDEO: PlaybackMedia = { key: 'video:a', kind: 'video', id: 'a', title: 'Video A' };
const LIVE: PlaybackMedia = { key: 'live:x:0:url', kind: 'live', id: 'x', title: 'Live X' };
const SOURCE = { uri: 'https://edge.floatplane.test/a.m3u8' };
const METRICS = {
  frame: { x: 0, y: 0, width: 400, height: 800 },
  insets: { top: 40, bottom: 20, left: 0, right: 0 },
};

const app = (): ReactElement => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <PlaybackProvider>
      <PlayQueueProvider signedIn>
        <CaptureStores />
        <MiniPlayer />
      </PlayQueueProvider>
    </PlaybackProvider>
  </SafeAreaProvider>
);

describe('MiniPlayer next button', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function renderPlaying() {
    await render(app());
    await act(() => {
      stores.playback.start(VIDEO, SOURCE, jest.fn());
    });
  }

  it('is not shown while nothing is queued', async () => {
    await renderPlaying();
    expect(screen.getByLabelText('Play')).toBeTruthy();
    expect(screen.queryByLabelText('Play next video')).toBeNull();
  });

  it('shows up while another video is queued and starts loading the first one when pressed', async () => {
    await renderPlaying();
    await act(() => {
      stores.queue.add({ postId: 'n1', title: 'Next 1' });
      stores.queue.add({ postId: 'n2', title: 'Next 2' });
    });
    await fireEvent.press(screen.getByLabelText('Play next video'));
    expect(stores.queue.getSnapshot().starting?.postId).toBe('n1');
  });

  it('skips the playing video itself: not shown when only it is queued, next is the one after it', async () => {
    await renderPlaying();
    await act(() => {
      stores.queue.add({ postId: 'a', title: 'Video A' });
    });
    expect(screen.queryByLabelText('Play next video')).toBeNull();

    await act(() => {
      stores.queue.add({ postId: 'n1', title: 'Next 1' });
    });
    await fireEvent.press(screen.getByLabelText('Play next video'));
    expect(stores.queue.getSnapshot().starting?.postId).toBe('n1');
  });

  it('is not shown for a livestream', async () => {
    await render(app());
    await act(() => {
      stores.playback.start(LIVE, SOURCE, jest.fn());
      stores.queue.add({ postId: 'n1', title: 'Next 1' });
    });
    expect(screen.getByLabelText('Close mini player')).toBeTruthy();
    expect(screen.queryByLabelText('Play next video')).toBeNull();
  });

  it('goes away again when the queue empties', async () => {
    await renderPlaying();
    await act(() => {
      stores.queue.add({ postId: 'n1', title: 'Next 1' });
    });
    expect(screen.getByLabelText('Play next video')).toBeTruthy();
    await act(() => {
      stores.queue.clear();
    });
    expect(screen.queryByLabelText('Play next video')).toBeNull();
  });
});
