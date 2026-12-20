import type { ReactElement } from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CaptureStores, stores } from '@test/queue-stores';
import { lastAlert, pressAlertButton, spyOnAlert } from '@test/alert';

import { PlaybackProvider } from '@/components/player/PlaybackSession';
import { PlayQueueProvider } from '@/components/queue/PlayQueue';
import { QueueScreen } from '@/components/queue/QueueScreen';
import type { QueueItem } from '@/utils/play-queue';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const METRICS = {
  frame: { x: 0, y: 0, width: 400, height: 800 },
  insets: { top: 40, bottom: 20, left: 0, right: 0 },
};
const SOURCE = { uri: 'https://edge.floatplane.test/a.m3u8' };

const item = (id: string, durationSeconds?: number): QueueItem => ({
  postId: id,
  title: `Video ${id}`,
  durationSeconds,
});

const app = (): ReactElement => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <PlaybackProvider>
      <PlayQueueProvider signedIn>
        <CaptureStores />
        <QueueScreen />
      </PlayQueueProvider>
    </PlaybackProvider>
  </SafeAreaProvider>
);

const queued = () => stores.queue.getSnapshot().items.map((entry) => entry.postId);
const rows = () =>
  screen.queryAllByTestId(/^queue-item-/).map((row) => row.props['testID'] as string);
/** The screen-reader actions of a row. */
const names = (id: string) =>
  (screen.getByTestId(`queue-item-${id}`).props['accessibilityActions'] as { name: string }[]).map(
    ({ name }) => name,
  );
let alertSpy: ReturnType<typeof spyOnAlert>;

beforeEach(() => {
  mockPush.mockReset();
  alertSpy = spyOnAlert(Alert);
});

async function renderQueue(...ids: string[]) {
  await render(app());
  await act(() => {
    for (const id of ids) {
      stores.queue.add(item(id, 600));
    }
  });
}

describe('an empty queue', () => {
  it('says so and shows no summary, Up next or clear button', async () => {
    await renderQueue();
    expect(screen.getByText('Queue')).toBeTruthy();
    expect(screen.getByTestId('queue-empty')).toBeTruthy();
    expect(screen.getByText('Your queue is empty')).toBeTruthy();
    expect(screen.queryByTestId('queue-summary')).toBeNull();
    expect(screen.queryByText('Up next')).toBeNull();
    expect(screen.queryByTestId('queue-clear')).toBeNull();
    expect(screen.queryByTestId('queue-now-playing')).toBeNull();
  });
});

describe('a queue with videos', () => {
  it('lists them in order under Up next, with the summary', async () => {
    await renderQueue('a', 'b');
    expect(rows()).toEqual(['queue-item-a', 'queue-item-b']);
    expect(screen.getByText('Up next')).toBeTruthy();
    expect(screen.getByTestId('queue-summary')).toHaveTextContent('2 videos · 20 min');
    expect(screen.queryByTestId('queue-empty')).toBeNull();
  });

  it('tapping a video plays it now', async () => {
    await renderQueue('a', 'b');
    await fireEvent.press(screen.getByTestId('queue-item-b'));
    expect(stores.queue.getSnapshot().starting?.postId).toBe('b');
  });

  it('the ✕ removes it', async () => {
    await renderQueue('a', 'b');
    await fireEvent.press(screen.getByTestId('queue-remove-a'));
    expect(queued()).toEqual(['b']);
  });

  it('shows Starting… on the video that is loading', async () => {
    await renderQueue('a', 'b');
    await act(() => {
      stores.queue.play('b');
    });
    expect(within(screen.getByTestId('queue-item-b')).getByText('Starting…')).toBeTruthy();
    expect(within(screen.getByTestId('queue-item-a')).queryByText('Starting…')).toBeNull();
  });

  it('marks only the first video as first and the last as last (screen reader actions)', async () => {
    await renderQueue('a', 'b', 'c');
    expect(names('a')).toEqual(['down', 'remove']);
    expect(names('b')).toEqual(['top', 'up', 'down', 'remove']);
    expect(names('c')).toEqual(['top', 'up', 'remove']);
  });
});

describe('the options sheet', () => {
  async function openSheet(id: string) {
    await fireEvent(screen.getByTestId(`queue-item-${id}`), 'longPress');
    expect(screen.getByTestId('queue-sheet-title')).toHaveTextContent(`Video ${id}`);
  }

  it('opens on long-press and closes with Cancel', async () => {
    await renderQueue('a', 'b');
    expect(screen.queryByTestId('queue-sheet')).toBeNull();
    await openSheet('a');
    await fireEvent.press(screen.getByTestId('queue-sheet-cancel'));
    expect(screen.queryByTestId('queue-sheet')).toBeNull();
    expect(queued()).toEqual(['a', 'b']);
  });

  it('Play now plays the video', async () => {
    await renderQueue('a', 'b');
    await openSheet('b');
    await fireEvent.press(screen.getByTestId('queue-sheet-play'));
    expect(stores.queue.getSnapshot().starting?.postId).toBe('b');
    expect(screen.queryByTestId('queue-sheet')).toBeNull();
  });

  it('moves the video', async () => {
    await renderQueue('a', 'b', 'c');
    await openSheet('c');
    await fireEvent.press(screen.getByTestId('queue-sheet-top'));
    expect(queued()).toEqual(['c', 'a', 'b']);

    await openSheet('a');
    await fireEvent.press(screen.getByTestId('queue-sheet-down'));
    expect(queued()).toEqual(['c', 'b', 'a']);

    await openSheet('a');
    await fireEvent.press(screen.getByTestId('queue-sheet-up'));
    expect(queued()).toEqual(['c', 'a', 'b']);
  });

  it('removes the video', async () => {
    await renderQueue('a', 'b');
    await openSheet('a');
    await fireEvent.press(screen.getByTestId('queue-sheet-remove'));
    expect(queued()).toEqual(['b']);
    expect(screen.queryByTestId('queue-sheet')).toBeNull();
  });

  it('closes when its video leaves the queue', async () => {
    await renderQueue('a', 'b');
    await openSheet('a');
    await act(() => {
      stores.queue.remove('a');
    });
    expect(screen.queryByTestId('queue-sheet')).toBeNull();
  });

  it('knows the video position: the first one cannot move up or to the top', async () => {
    await renderQueue('a', 'b');
    await openSheet('a');
    expect(screen.queryByTestId('queue-sheet-top')).toBeNull();
    expect(screen.queryByTestId('queue-sheet-up')).toBeNull();
    expect(screen.getByTestId('queue-sheet-down')).toBeTruthy();
  });
});

describe('now playing', () => {
  it('shows the playing video, with its channel, and opens its page when tapped', async () => {
    await renderQueue('a');
    await act(() => {
      stores.playback.start(
        { key: 'video:x', kind: 'video', id: 'x', title: 'Playing X', subtitle: 'Tech' },
        SOURCE,
        jest.fn(),
      );
    });
    expect(screen.getByText('Now playing')).toBeTruthy();
    expect(within(screen.getByTestId('queue-now-playing')).getByText('Playing X')).toBeTruthy();
    expect(within(screen.getByTestId('queue-now-playing')).getByText('Tech')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('queue-now-playing'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/video/[id]', params: { id: 'x' } });
  });

  it('shows it even with an empty queue', async () => {
    await renderQueue();
    await act(() => {
      stores.playback.start(
        { key: 'video:x', kind: 'video', id: 'x', title: 'Playing X' },
        SOURCE,
        jest.fn(),
      );
    });
    expect(screen.getByTestId('queue-now-playing')).toBeTruthy();
    expect(screen.getByTestId('queue-empty')).toBeTruthy();
  });

  it('falls back to a generic title and has no channel line without them', async () => {
    await renderQueue();
    await act(() => {
      stores.playback.start({ key: 'video:x', kind: 'video', id: 'x' }, SOURCE, jest.fn());
    });
    const row = screen.getByTestId('queue-now-playing');
    expect(within(row).getByText('Video')).toBeTruthy();
    expect(row.props['accessibilityLabel']).toBe('Now playing: video. Open it');
  });

  it('is not shown for a livestream', async () => {
    await renderQueue();
    await act(() => {
      stores.playback.start(
        { key: 'live:x', kind: 'live', id: 'x', title: 'Live' },
        SOURCE,
        jest.fn(),
      );
    });
    expect(screen.queryByTestId('queue-now-playing')).toBeNull();
  });
});

describe('the video that is playing', () => {
  const playQueued = async (id: string) => {
    await act(() => {
      stores.playback.start(
        { key: `video:${id}`, kind: 'video', id, title: `Video ${id}` },
        SOURCE,
        jest.fn(),
      );
    });
  };

  it('is left out of Up next while it is still queued (a video leaves the queue once it plays)', async () => {
    await renderQueue('a', 'b', 'c');
    await playQueued('a');
    expect(rows()).toEqual(['queue-item-b', 'queue-item-c']);
    expect(screen.getByTestId('queue-summary')).toHaveTextContent('2 videos · 20 min');
    expect(within(screen.getByTestId('queue-now-playing')).getByText('Video a')).toBeTruthy();
  });

  it('numbers first and last among the videos that are shown', async () => {
    await renderQueue('a', 'b', 'c');
    await playQueued('a');
    expect(names('b')).toEqual(['down', 'remove']);
    expect(names('c')).toEqual(['top', 'up', 'remove']);
  });

  it('shows the empty state when only the playing video is queued', async () => {
    await renderQueue('a');
    await playQueued('a');
    expect(screen.getByTestId('queue-empty')).toBeTruthy();
    expect(screen.queryByTestId('queue-clear')).toBeNull();
    expect(screen.queryByTestId('queue-summary')).toBeNull();
    expect(screen.queryByText('Up next')).toBeNull();
  });
});

describe('Clear queue', () => {
  it('asks first, naming how many videos', async () => {
    await renderQueue('a', 'b');
    await fireEvent.press(screen.getByTestId('queue-clear'));
    expect(lastAlert(alertSpy).title).toBe('Clear queue?');
    expect(lastAlert(alertSpy).message).toBe(
      "Remove all 2 videos from the queue? What's playing keeps playing.",
    );
    expect(lastAlert(alertSpy).buttons.map((button) => button.text)).toEqual(['Cancel', 'Clear']);
    expect(queued()).toEqual(['a', 'b']);
  });

  it('says "the video" for a single one', async () => {
    await renderQueue('a');
    await fireEvent.press(screen.getByTestId('queue-clear'));
    expect(lastAlert(alertSpy).message).toBe(
      "Remove the video from the queue? What's playing keeps playing.",
    );
  });

  it('Clear empties the queue', async () => {
    await renderQueue('a', 'b');
    await fireEvent.press(screen.getByTestId('queue-clear'));
    await act(() => {
      pressAlertButton(alertSpy, 'Clear');
    });
    expect(queued()).toEqual([]);
    expect(screen.getByTestId('queue-empty')).toBeTruthy();
  });

  it('Clear also cancels a video that is loading', async () => {
    await renderQueue('a', 'b');
    await act(() => {
      stores.queue.play('a');
    });
    await fireEvent.press(screen.getByTestId('queue-clear'));
    await act(() => {
      pressAlertButton(alertSpy, 'Clear');
    });
    expect(stores.queue.getSnapshot().starting).toBeNull();
  });

  it('Cancel keeps it', async () => {
    await renderQueue('a', 'b');
    await fireEvent.press(screen.getByTestId('queue-clear'));
    await act(() => {
      pressAlertButton(alertSpy, 'Cancel');
    });
    expect(queued()).toEqual(['a', 'b']);
  });
});
