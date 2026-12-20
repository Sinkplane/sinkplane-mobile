/**
 * E2E: the play queue's playback — Add to queue from a list's long-press sheet starts the video in
 * the mini player (no page) when nothing plays, else queues it; a video leaves the queue once it
 * plays; the next one follows when a video ends (in the mini player, or on its page), or on the
 * mini player's Next button.
 */
import { FIXED_NOW, techMainChannel } from '@test/fixtures';

import { loadRuntime, type Runtime } from './helpers/runtime';
import { openVideo, player, shownIn } from './helpers/mini-player-page';
import {
  addToQueue,
  FIRST,
  longPress,
  openFeed,
  playToEnd,
  QUEUE_FILE,
  savedQueue,
  SECOND,
  startPlaying,
  THIRD,
  untilMiniPlayer,
} from './helpers/queue-flows';

const FIXED_ISO = FIXED_NOW.toISOString();

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

describe('Add to queue with nothing playing', () => {
  it('plays the video in the mini player with no page, and closes the sheet', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);

    expect(rt.screen.queryByTestId('video-screen')).toBeNull();
    expect(rt.screen.queryByTestId('download-actions-title')).toBeNull();
    expect(rt.mockVideoPlayerState.players).toHaveLength(1);
    expect(shownIn(rt, 'mini-player-video')).toBe(player(rt));
    expect(rt.screen.getByLabelText('Open Main Channel Video 01')).toBeTruthy();
    expect(player(rt).source).toMatchObject({ contentType: 'hls' });
  });

  it('keeps it queued until it plays, then takes it off the queue (and deletes the file)', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    expect(savedQueue(rt)).toEqual([FIRST]);

    await startPlaying(rt);

    expect(savedQueue(rt)).toEqual([]);
    expect(rt.fileSystem.files.has(QUEUE_FILE)).toBe(false);
  });

  it('resumes from the saved position and plays at the saved speed', async () => {
    rt.api.progress.set(FIRST, 125);
    rt.secureStore.set('playbackSpeed', '1.5');
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);

    expect(player(rt).seeks).toContain(125);
    expect(player(rt).playbackRate).toBe(1.5);
  });

  it('does not offer the action for the video that is playing', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);

    await longPress(rt, FIRST);
    expect(rt.screen.queryByTestId('queue-action-add')).toBeNull();
    expect(rt.screen.queryByTestId('queue-action-remove')).toBeNull();
  });
});

describe('Add to queue while something plays', () => {
  async function playFirst(): Promise<void> {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);
  }

  it('appends the video without interrupting what plays', async () => {
    await playFirst();
    const playing = player(rt);

    await addToQueue(rt, SECOND);
    await addToQueue(rt, THIRD);

    expect(savedQueue(rt)).toEqual([SECOND, THIRD]);
    expect(rt.mockVideoPlayerState.players).toHaveLength(1);
    expect(playing.released).toBe(false);
    expect(shownIn(rt, 'mini-player-video')).toBe(playing);
  });

  it('offers Remove from queue for a queued video, and removes it', async () => {
    await playFirst();
    await addToQueue(rt, SECOND);

    await longPress(rt, SECOND);
    expect(rt.screen.queryByTestId('queue-action-add')).toBeNull();
    await rt.fireEvent.press(rt.screen.getByTestId('queue-action-remove'));

    expect(savedQueue(rt)).toEqual([]);
    expect(rt.screen.queryByTestId('download-actions-title')).toBeNull();
  });

  it('is offered in the History tab too', async () => {
    rt.api.seedHistoryEntry(rt.defined(rt.api.channelVideos(techMainChannel.id)[1]), 30, FIXED_ISO);
    await playFirst();
    await rt.selectTab('history');
    await rt.until(() => {
      expect(rt.inTab('history').getByTestId(`video-list-item-${SECOND}`)).toBeTruthy();
    });

    await rt.fireEvent(
      rt.inTab('history').getByTestId(`video-list-item-${SECOND}`),
      'accessibilityAction',
      {
        nativeEvent: { actionName: 'longpress' },
      },
    );
    await rt.fireEvent.press(await rt.screen.findByTestId('queue-action-add'));

    expect(savedQueue(rt)).toEqual([SECOND]);
  });
});

describe('when the video in the mini player ends', () => {
  it('the next queued video plays in the mini player and leaves the queue once it plays', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);
    await addToQueue(rt, SECOND);
    await addToQueue(rt, THIRD);
    const first = player(rt);

    await playToEnd(rt);
    await rt.until(() => {
      expect(rt.mockVideoPlayerState.players).toHaveLength(2);
    });

    const second = player(rt);
    expect(second).not.toBe(first);
    expect(first.released).toBe(true);
    expect(shownIn(rt, 'mini-player-video')).toBe(second);
    expect(rt.screen.getByLabelText('Open Main Channel Video 02')).toBeTruthy();
    expect(rt.screen.queryByTestId('video-screen')).toBeNull();
    expect(savedQueue(rt)).toEqual([SECOND, THIRD]);

    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([THIRD]);
  });

  it('a video added after the last one ended starts right away in the mini player', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);
    const first = player(rt);

    await playToEnd(rt);
    await addToQueue(rt, SECOND);
    await rt.until(() => {
      expect(rt.mockVideoPlayerState.players).toHaveLength(2);
    });

    expect(player(rt)).not.toBe(first);
    expect(rt.screen.getByLabelText('Open Main Channel Video 02')).toBeTruthy();
    expect(rt.screen.queryByTestId('video-screen')).toBeNull();
    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([]);
  });

  it('with nothing queued, nothing else starts', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);

    await playToEnd(rt);
    await rt.act(async () => {
      await Promise.resolve();
    });

    expect(rt.mockVideoPlayerState.players).toHaveLength(1);
  });
});

describe('the mini player Next button', () => {
  it('is hidden while nothing else is queued, then plays the next queued video', async () => {
    await openFeed(rt);
    await addToQueue(rt, FIRST);
    await untilMiniPlayer(rt);
    await startPlaying(rt);
    expect(rt.screen.queryByLabelText('Play next video')).toBeNull();

    await addToQueue(rt, SECOND);
    const first = player(rt);
    await rt.fireEvent.press(rt.screen.getByLabelText('Play next video'));
    await rt.until(() => {
      expect(rt.mockVideoPlayerState.players).toHaveLength(2);
    });

    expect(first.released).toBe(true);
    expect(rt.screen.getByLabelText('Open Main Channel Video 02')).toBeTruthy();
    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([]);
    expect(rt.screen.queryByLabelText('Play next video')).toBeNull();
  });
});

describe('on a video page', () => {
  it('replaces the page with the next queued video when it ends, with no suggestions', async () => {
    rt.fileSystem.files.set(
      QUEUE_FILE,
      JSON.stringify([
        { postId: SECOND, title: 'Main Channel Video 02' },
        { postId: THIRD, title: 'Main Channel Video 03' },
      ]),
    );
    await openFeed(rt);
    await openVideo(rt, FIRST);
    await startPlaying(rt);

    await playToEnd(rt);
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-title')).toHaveTextContent('Main Channel Video 02');
    });

    expect(rt.screen.queryByTestId('suggested-videos')).toBeNull();
    expect(rt.screen.getAllByTestId('video-screen')).toHaveLength(1);
    await rt.until(() => {
      expect(rt.mockVideoPlayerState.players).toHaveLength(2);
    });
    // It stays queued until its page plays it.
    expect(savedQueue(rt)).toEqual([SECOND, THIRD]);

    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([THIRD]);
  });

  it('shows no suggested videos at the end while something is queued', async () => {
    rt.fileSystem.files.set(
      QUEUE_FILE,
      JSON.stringify([{ postId: THIRD, title: 'Main Channel Video 03' }]),
    );
    await openFeed(rt);
    await openVideo(rt, FIRST);
    await startPlaying(rt);
    await rt.until(() => {
      expect(rt.api.requestsTo('/api/v3/content/related')).toHaveLength(1);
    });

    await playToEnd(rt);
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-title')).toHaveTextContent('Main Channel Video 03');
    });
    expect(rt.screen.queryByTestId('suggested-videos')).toBeNull();
  });

  it('takes a queued video off the queue once it plays on its page', async () => {
    rt.fileSystem.files.set(
      QUEUE_FILE,
      JSON.stringify([
        { postId: FIRST, title: 'Main Channel Video 01' },
        { postId: SECOND, title: 'Main Channel Video 02' },
      ]),
    );
    await openFeed(rt);
    await openVideo(rt, SECOND);
    expect(savedQueue(rt)).toEqual([FIRST, SECOND]);

    await startPlaying(rt);
    expect(savedQueue(rt)).toEqual([FIRST]);
  });

  it('stays after the last video when nothing else is queued, offering the suggestions', async () => {
    await openFeed(rt);
    await openVideo(rt, FIRST);
    await startPlaying(rt);
    await playToEnd(rt);
    await rt.until(() => {
      expect(rt.screen.getByTestId('suggested-videos')).toBeTruthy();
    });
  });
});
