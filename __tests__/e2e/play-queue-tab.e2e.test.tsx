/**
 * E2E: the Queue tab (Now playing, Up next, row actions, Clear queue), the queue's persistence
 * (saved file, sign-out).
 */
import { lastAlert, pressAlertButton } from '@test/alert';

import { loadRuntime, type Runtime } from './helpers/runtime';
import { player, shownIn } from './helpers/mini-player-page';
import {
  addToQueue,
  FIRST,
  openFeed,
  QUEUE_FILE,
  savedQueue,
  SECOND,
  startPlaying,
  THIRD,
  untilMiniPlayer,
} from './helpers/queue-flows';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const queueTab = () => rt.inTab('queue');
const entry = (postId: string, n: number) => ({
  postId,
  title: `Main Channel Video 0${String(n)}`,
  channel: 'Main Channel',
  durationSeconds: 600,
});

function seedQueue(...ids: [string, number][]): void {
  rt.fileSystem.files.set(
    QUEUE_FILE,
    JSON.stringify(ids.map(([postId, number]) => entry(postId, number))),
  );
}

async function openQueueTab(): Promise<void> {
  await rt.selectTab('queue');
  await rt.until(() => {
    expect(rt.selectedTab()).toBe('queue');
  });
}

const rowIds = (): string[] =>
  queueTab()
    .queryAllByTestId(/^queue-item-/)
    .map((row) => String(row.props['testID']).replace('queue-item-', ''));

describe('the Queue tab', () => {
  it('sits second, after Videos, and starts out empty', async () => {
    await openFeed(rt);
    await openQueueTab();
    expect(queueTab().getByText('Your queue is empty')).toBeTruthy();
    expect(queueTab().queryByTestId('queue-summary')).toBeNull();
  });

  it('lists the saved queue with its summary, and plays a tapped video in the mini player', async () => {
    seedQueue([SECOND, 2], [THIRD, 3]);
    await openFeed(rt);
    await openQueueTab();

    expect(rowIds()).toEqual([SECOND, THIRD]);
    expect(queueTab().getByTestId('queue-summary')).toHaveTextContent('2 videos · 20 min');
    expect(queueTab().getByText('Main Channel Video 02')).toBeTruthy();

    await rt.fireEvent.press(queueTab().getByTestId(`queue-item-${THIRD}`));
    await untilMiniPlayer(rt);
    expect(rt.screen.queryByTestId('video-screen')).toBeNull();
    expect(rt.screen.getByLabelText('Open Main Channel Video 03')).toBeTruthy();

    // It leaves the queue once it plays; the one before it stays.
    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([SECOND]);
  });

  it('shows what is playing above Up next, without repeating it in the list', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await addToQueue(rt, SECOND);

    await openQueueTab();
    // The first video is still loading: it is queued until it plays, so it is left out of Up next.
    expect(queueTab().getByTestId('queue-now-playing')).toBeTruthy();
    expect(
      rt.within(queueTab().getByTestId('queue-now-playing')).getByText('Main Channel Video 01'),
    ).toBeTruthy();
    expect(rowIds()).toEqual([SECOND]);

    await startPlaying(rt);
    expect(rowIds()).toEqual([SECOND]);
  });

  it('opens the page of the playing video from Now playing, on the same player', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);
    const playing = player(rt);

    await openQueueTab();
    await rt.fireEvent.press(queueTab().getByTestId('queue-now-playing'));
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-screen')).toBeTruthy();
    });
    expect(shownIn(rt, 'video-view')).toBe(playing);
    expect(rt.mockVideoPlayerState.players).toHaveLength(1);
  });

  it('removes a video with the ✕', async () => {
    seedQueue([SECOND, 2], [THIRD, 3]);
    await openFeed(rt);
    await openQueueTab();

    await rt.fireEvent.press(queueTab().getByTestId(`queue-remove-${SECOND}`));

    expect(rowIds()).toEqual([THIRD]);
    expect(savedQueue(rt)).toEqual([THIRD]);
  });

  it('moves and removes a video from its long-press sheet', async () => {
    seedQueue([FIRST, 1], [SECOND, 2], [THIRD, 3]);
    await openFeed(rt);
    await openQueueTab();
    const open = async (id: string) => {
      await rt.fireEvent(queueTab().getByTestId(`queue-item-${id}`), 'longPress');
      await rt.until(() => {
        expect(rt.screen.getByTestId('queue-sheet')).toBeTruthy();
      });
    };

    await open(THIRD);
    expect(rt.screen.getByTestId('queue-sheet-title')).toHaveTextContent('Main Channel Video 03');
    await rt.fireEvent.press(rt.screen.getByTestId('queue-sheet-top'));
    expect(rowIds()).toEqual([THIRD, FIRST, SECOND]);
    expect(savedQueue(rt)).toEqual([THIRD, FIRST, SECOND]);
    expect(rt.screen.queryByTestId('queue-sheet')).toBeNull();

    await open(THIRD);
    // First in the queue: it can only go down.
    expect(rt.screen.queryByTestId('queue-sheet-top')).toBeNull();
    expect(rt.screen.queryByTestId('queue-sheet-up')).toBeNull();
    await rt.fireEvent.press(rt.screen.getByTestId('queue-sheet-down'));
    expect(savedQueue(rt)).toEqual([FIRST, THIRD, SECOND]);

    await open(SECOND);
    expect(rt.screen.queryByTestId('queue-sheet-down')).toBeNull();
    await rt.fireEvent.press(rt.screen.getByTestId('queue-sheet-up'));
    expect(savedQueue(rt)).toEqual([FIRST, SECOND, THIRD]);

    await open(FIRST);
    await rt.fireEvent.press(rt.screen.getByTestId('queue-sheet-remove'));
    expect(savedQueue(rt)).toEqual([SECOND, THIRD]);

    await open(SECOND);
    await rt.fireEvent.press(rt.screen.getByTestId('queue-sheet-cancel'));
    expect(rt.screen.queryByTestId('queue-sheet')).toBeNull();
    expect(savedQueue(rt)).toEqual([SECOND, THIRD]);
  });

  it('plays a video from its sheet', async () => {
    seedQueue([SECOND, 2], [THIRD, 3]);
    await openFeed(rt);
    await openQueueTab();
    await rt.fireEvent(queueTab().getByTestId(`queue-item-${SECOND}`), 'longPress');
    await rt.fireEvent.press(await rt.screen.findByTestId('queue-sheet-play'));
    await untilMiniPlayer(rt);
    expect(rt.screen.getByLabelText('Open Main Channel Video 02')).toBeTruthy();
  });

  it('moves a video with a screen reader action', async () => {
    seedQueue([SECOND, 2], [THIRD, 3]);
    await openFeed(rt);
    await openQueueTab();
    await rt.fireEvent(queueTab().getByTestId(`queue-item-${THIRD}`), 'accessibilityAction', {
      nativeEvent: { actionName: 'top' },
    });
    expect(savedQueue(rt)).toEqual([THIRD, SECOND]);
    await rt.fireEvent(queueTab().getByTestId(`queue-item-${THIRD}`), 'accessibilityAction', {
      nativeEvent: { actionName: 'remove' },
    });
    expect(savedQueue(rt)).toEqual([SECOND]);
  });
});

describe('Clear queue', () => {
  it('asks first, and Clear empties the queue and its file', async () => {
    seedQueue([SECOND, 2], [THIRD, 3]);
    await openFeed(rt);
    await openQueueTab();

    await rt.fireEvent.press(queueTab().getByTestId('queue-clear'));
    expect(lastAlert(rt.alert).title).toBe('Clear queue?');
    expect(savedQueue(rt)).toEqual([SECOND, THIRD]);

    await rt.act(() => {
      pressAlertButton(rt.alert, 'Clear');
    });
    expect(queueTab().getByTestId('queue-empty')).toBeTruthy();
    expect(rt.fileSystem.files.has(QUEUE_FILE)).toBe(false);
  });

  it('Cancel keeps it', async () => {
    seedQueue([SECOND, 2]);
    await openFeed(rt);
    await openQueueTab();
    await rt.fireEvent.press(queueTab().getByTestId('queue-clear'));
    await rt.act(() => {
      pressAlertButton(rt.alert, 'Cancel');
    });
    expect(rowIds()).toEqual([SECOND]);
  });

  it('leaves what plays playing', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);
    await addToQueue(rt, SECOND);
    await openQueueTab();

    await rt.fireEvent.press(queueTab().getByTestId('queue-clear'));
    await rt.act(() => {
      pressAlertButton(rt.alert, 'Clear');
    });

    expect(rt.screen.getByTestId('mini-player')).toBeTruthy();
    expect(player(rt).playing).toBe(true);
    expect(rt.screen.queryByLabelText('Play next video')).toBeNull();
  });
});

describe('persistence', () => {
  it('restores the saved queue on launch, without restoring what played', async () => {
    seedQueue([SECOND, 2]);
    await openFeed(rt);
    await openQueueTab();
    expect(rowIds()).toEqual([SECOND]);
    expect(rt.screen.queryByTestId('mini-player')).toBeNull();
  });

  it('ignores damaged entries and a damaged file', async () => {
    rt.fileSystem.files.set(QUEUE_FILE, JSON.stringify([{ nope: true }, entry(SECOND, 2), 'text']));
    await openFeed(rt);
    await openQueueTab();
    expect(rowIds()).toEqual([SECOND]);
  });

  it('forgets the queue when the user signs out', async () => {
    seedQueue([SECOND, 2], [THIRD, 3]);
    rt.notifications.mockNotifications.promptAnswer = 'denied';
    await openFeed(rt);
    await rt.selectTab('settings');
    await rt.until(() => {
      expect(rt.selectedTab()).toBe('settings');
    });

    await rt.fireEvent.press(rt.inTab('settings').getByText('Sign Out'));
    await rt.until(() => {
      expect(rt.screen.getByText('Sign in to Floatplane')).toBeTruthy();
    });

    expect(rt.fileSystem.files.has(QUEUE_FILE)).toBe(false);
  });

  it('keeps the queue when the app launches signed out', async () => {
    seedQueue([SECOND, 2]);
    await rt.renderApp();
    await rt.until(() => {
      expect(rt.screen.getByText('Sign in to Floatplane')).toBeTruthy();
    });
    expect(savedQueue(rt)).toEqual([SECOND]);
  });
});
