/**
 * Shared steps of the play queue E2E suites (play-queue*.e2e.test.tsx): the feed's long-press
 * sheet, the saved queue file, and the mini player the queue plays in.
 */
import type { QueueItem } from '@/utils/play-queue';

import { player } from './mini-player-page';
import type { Runtime } from './runtime';

export const QUEUE_FILE = 'file:///document/play-queue.json';

/** The first three Tech Main feed videos (`Main Channel Video 01` …). */
export const FIRST = 'ch-tech-main-01';
export const SECOND = 'ch-tech-main-02';
export const THIRD = 'ch-tech-main-03';

/** The ids in the saved queue file (empty when there is none). */
export function savedQueue(rt: Runtime): string[] {
  const text = rt.fileSystem.files.get(QUEUE_FILE);
  return text === undefined ? [] : (JSON.parse(text) as QueueItem[]).map((item) => item.postId);
}

/** Launch the signed-in app and wait for the feed. */
export async function openFeed(rt: Runtime): Promise<void> {
  rt.seedSession();
  await rt.renderApp();
  await rt.until(() => {
    expect(rt.inTab('index').getByText('Main Channel Video 01')).toBeTruthy();
  });
}

/** Long-press a feed item (its accessibility action, as a screen reader would). */
export async function longPress(rt: Runtime, id: string): Promise<void> {
  await rt.fireEvent(
    rt.inTab('index').getByTestId(`video-list-item-${id}`),
    'accessibilityAction',
    {
      nativeEvent: { actionName: 'longpress' },
    },
  );
  await rt.until(() => {
    expect(rt.screen.getByTestId('download-actions-title')).toBeTruthy();
  });
}

/** Add a feed video to the queue from its long-press sheet. */
export async function addToQueue(rt: Runtime, id: string): Promise<void> {
  await longPress(rt, id);
  await rt.fireEvent.press(rt.screen.getByTestId('queue-action-add'));
}

/** Wait for the mini player to appear (a queued video started loading and got its player). */
export async function untilMiniPlayer(rt: Runtime): Promise<void> {
  await rt.until(() => {
    expect(rt.screen.getByTestId('mini-player')).toBeTruthy();
  });
}

/** The current player's stream becomes playable: the mini player starts it, so it is playing. */
export async function startPlaying(rt: Runtime): Promise<void> {
  await rt.act(() => {
    player(rt).setStatus('readyToPlay');
  });
  await rt.until(() => {
    expect(player(rt).playing).toBe(true);
  });
}

/** The current player reaches the end of its video. */
export async function playToEnd(rt: Runtime): Promise<void> {
  await rt.act(() => {
    player(rt).emit('playToEnd');
  });
}
