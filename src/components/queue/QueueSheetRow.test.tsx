import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { CaptureStores, stores } from '@test/queue-stores';

import { PlaybackProvider, type PlaybackMedia } from '@/components/player/PlaybackSession';
import { PlayQueueProvider } from '@/components/queue/PlayQueue';
import { QueueSheetRow, useAddToQueue } from '@/components/queue/QueueSheetRow';
import type { DownloadTarget } from '@/utils/download-target';
import type { QueueItem } from '@/utils/play-queue';

const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();

const TARGET: DownloadTarget = {
  postId: 'p1',
  title: 'Home Lab',
  attachmentId: 'g1',
  channel: 'Tech',
  thumbnailUrl: 'https://img/p1.jpg',
  durationSeconds: 90,
};
const item = (id: string): QueueItem => ({ postId: id, title: `Video ${id}` });
const media = (id: string): PlaybackMedia => ({ key: `video:${id}`, kind: 'video', id });
const SOURCE = { uri: 'https://edge.floatplane.test/a.m3u8' };

const wrap = (children: ReactElement): ReactElement => (
  <PlaybackProvider>
    <PlayQueueProvider signedIn>
      <CaptureStores />
      {children}
    </PlayQueueProvider>
  </PlaybackProvider>
);

beforeEach(() => {
  announce.mockClear();
});

describe('QueueSheetRow', () => {
  it('offers Add to queue, adds the video and closes the sheet', async () => {
    const onDone = jest.fn();
    await render(wrap(<QueueSheetRow target={TARGET} onDone={onDone} />));
    expect(screen.getByText('Add to queue')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('queue-action-add'));

    expect(stores.queue.getSnapshot().items).toEqual([
      {
        postId: 'p1',
        title: 'Home Lab',
        channel: 'Tech',
        thumbnailUrl: 'https://img/p1.jpg',
        durationSeconds: 90,
      },
    ]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('offers Remove from queue for a queued video, removes it and closes the sheet', async () => {
    const onDone = jest.fn();
    await render(wrap(<QueueSheetRow target={TARGET} onDone={onDone} />));
    await act(() => {
      stores.queue.add(item('other'));
      stores.queue.add(item('p1'));
    });
    expect(screen.queryByTestId('queue-action-add')).toBeNull();
    expect(screen.getByText('Remove from queue')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('queue-action-remove'));

    expect(stores.queue.getSnapshot().items.map((queued) => queued.postId)).toEqual(['other']);
    expect(announce).toHaveBeenCalledWith('Removed from queue');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('is not offered for the video that is playing', async () => {
    await render(wrap(<QueueSheetRow target={TARGET} onDone={jest.fn()} />));
    await act(() => {
      stores.playback.start(media('p1'), SOURCE, jest.fn());
    });
    expect(screen.queryByTestId('queue-action-add')).toBeNull();
    expect(screen.queryByTestId('queue-action-remove')).toBeNull();
  });

  it('is offered for another video than the one that is playing, or while a livestream plays', async () => {
    await render(wrap(<QueueSheetRow target={TARGET} onDone={jest.fn()} />));
    await act(() => {
      stores.playback.start(media('other'), SOURCE, jest.fn());
    });
    expect(screen.getByTestId('queue-action-add')).toBeTruthy();

    await act(() => {
      stores.playback.start({ key: 'live:p1', kind: 'live', id: 'p1' }, SOURCE, jest.fn());
    });
    expect(screen.getByTestId('queue-action-add')).toBeTruthy();
  });
});

describe('useAddToQueue', () => {
  const setup = async () => {
    const { result } = await renderHook(() => useAddToQueue(), {
      wrapper: ({ children }) => wrap(<>{children}</>),
    });
    return result;
  };

  it('with nothing queued, loading or playing: queues the video and starts it right away', async () => {
    const add = await setup();
    await act(() => {
      add.current(item('a'));
    });
    expect(stores.queue.getSnapshot().items).toEqual([item('a')]);
    expect(stores.queue.getSnapshot().starting).toEqual(item('a'));
    expect(announce).toHaveBeenCalledWith('Playing Video a');
  });

  it('while something is queued: appends without starting', async () => {
    const add = await setup();
    await act(() => {
      stores.queue.add(item('a'));
      add.current(item('b'));
    });
    expect(stores.queue.getSnapshot().items.map((queued) => queued.postId)).toEqual(['a', 'b']);
    expect(stores.queue.getSnapshot().starting).toBeNull();
    expect(announce).toHaveBeenCalledWith('Added to queue');
  });

  it('while a video is loading: appends without starting another', async () => {
    const add = await setup();
    await act(() => {
      stores.queue.add(item('a'));
      stores.queue.play('a');
      add.current(item('b'));
    });
    expect(stores.queue.getSnapshot().items).toEqual([item('a'), item('b')]);
    expect(stores.queue.getSnapshot().starting).toEqual(item('a'));
    expect(announce).toHaveBeenCalledWith('Added to queue');
  });

  it('while a video plays: appends without starting', async () => {
    const add = await setup();
    await act(() => {
      stores.playback.start(media('x'), SOURCE, jest.fn());
      add.current(item('a'));
    });
    expect(stores.queue.getSnapshot().items).toEqual([item('a')]);
    expect(stores.queue.getSnapshot().starting).toBeNull();
    expect(announce).toHaveBeenCalledWith('Added to queue');
  });

  it('does not announce playing for a video that was queued already', async () => {
    const add = await setup();
    await act(() => {
      add.current(item('a'));
    });
    announce.mockClear();
    await act(() => {
      add.current(item('a'));
    });
    expect(announce).toHaveBeenCalledWith('Added to queue');
  });
});
