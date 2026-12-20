/**
 * E2E: the ways a queued video can fail to start or play — a downloaded video plays from its
 * file (even offline), a failing delivery, an offline stream or a playlist error says so and keeps
 * the video queued, and removing a video that is still loading cancels it.
 */
import { downloadUri, makeDownloadedVideo } from '@test/fixtures-downloads';
import { lastAlert, pressAlertButton } from '@test/alert';

import { loadRuntime, type Runtime } from './helpers/runtime';
import { player } from './helpers/mini-player-page';
import {
  addToQueue,
  FIRST,
  openFeed,
  savedQueue,
  startPlaying,
  untilMiniPlayer,
} from './helpers/queue-flows';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const queueTab = () => rt.inTab('queue');

async function openQueueTab(): Promise<void> {
  await rt.selectTab('queue');
  await rt.until(() => {
    expect(rt.selectedTab()).toBe('queue');
  });
}

describe('a downloaded video', () => {
  it('plays from its file, with no stream request', async () => {
    rt.seedDownloads([
      makeDownloadedVideo({
        postId: FIRST,
        title: 'Main Channel Video 01',
        channel: 'Main Channel',
        hasThumbnail: false,
      }),
    ]);
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);

    expect(player(rt).source).toMatchObject({ uri: downloadUri(FIRST) });
    expect(rt.api.deliveryRequests('onDemand')).toEqual([]);
    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([]);
  });

  it('plays offline, where a stream could not', async () => {
    rt.seedDownloads([
      makeDownloadedVideo({ postId: FIRST, title: 'Main Channel Video 01', hasThumbnail: false }),
    ]);
    await openFeed(rt);
    rt.network.offline();
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    expect(player(rt).source).toMatchObject({ uri: downloadUri(FIRST) });
  });
});

describe('a video that cannot start', () => {
  it('says so and keeps it queued when its delivery fails', async () => {
    rt.api.failRequests(
      'GET /api/v3/delivery/info',
      { status: 503, body: 'cdn down' },
      { count: 10, where: (req) => req.params.get('scenario') === 'onDemand' },
    );
    await openFeed(rt);
    await addToQueue(rt, FIRST);

    await rt.until(() => {
      expect(rt.alert).toHaveBeenCalled();
    });
    expect(lastAlert(rt.alert)).toMatchObject({
      title: "Couldn't play \u201CMain Channel Video 01\u201D",
      message: 'It stays in your queue. Check your connection and try again.',
    });
    expect(rt.screen.queryByTestId('mini-player')).toBeNull();
    expect(savedQueue(rt)).toEqual([FIRST]);
  });

  it('says so and keeps a not downloaded video queued while offline', async () => {
    await openFeed(rt);
    rt.network.offline();
    await addToQueue(rt, FIRST);

    await rt.until(() => {
      expect(rt.alert).toHaveBeenCalled();
    });
    expect(lastAlert(rt.alert).title).toBe("Couldn't play \u201CMain Channel Video 01\u201D");
    expect(rt.screen.queryByTestId('mini-player')).toBeNull();
    expect(savedQueue(rt)).toEqual([FIRST]);
  });

  it('closes the mini player and keeps the video queued when its stream errors before playing', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    const failing = player(rt);

    await rt.act(() => {
      failing.status = 'error';
      failing.emit('statusChange', { status: 'error', error: { message: 'playlist' } });
    });

    expect(lastAlert(rt.alert).title).toBe("Couldn't play \u201CMain Channel Video 01\u201D");
    expect(rt.screen.queryByTestId('mini-player')).toBeNull();
    expect(failing.released).toBe(true);
    expect(savedQueue(rt)).toEqual([FIRST]);
  });

  it('can be started again from the Queue tab', async () => {
    rt.api.failRequests(
      'GET /api/v3/delivery/info',
      { status: 503, body: 'cdn down' },
      { count: 3, where: (req) => req.params.get('scenario') === 'onDemand' },
    );
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await rt.until(() => {
      expect(rt.alert).toHaveBeenCalled();
    });

    await openQueueTab();
    await rt.fireEvent.press(queueTab().getByTestId(`queue-item-${FIRST}`));
    await untilMiniPlayer(rt);
    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([]);
  });

  it('is not started when it is removed while it still loads', async () => {
    rt.api.latencyMs = 1000;
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await openQueueTab();
    expect(
      rt.within(queueTab().getByTestId(`queue-item-${FIRST}`)).getByText('Starting…'),
    ).toBeTruthy();

    await rt.fireEvent.press(queueTab().getByTestId(`queue-remove-${FIRST}`));
    await rt.act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(rt.screen.queryByTestId('mini-player')).toBeNull();
    expect(rt.mockVideoPlayerState.players).toHaveLength(0);
    expect(savedQueue(rt)).toEqual([]);
  });

  it('is not started when the queue is cleared while it still loads', async () => {
    rt.api.latencyMs = 1000;
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await openQueueTab();

    await rt.fireEvent.press(queueTab().getByTestId('queue-clear'));
    await rt.act(() => {
      pressAlertButton(rt.alert, 'Clear');
    });
    await rt.act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(rt.screen.queryByTestId('mini-player')).toBeNull();
    expect(rt.mockVideoPlayerState.players).toHaveLength(0);
  });
});
