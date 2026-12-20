import { mockFileSystem } from '@test/mocks/expo-file-system';

import {
  appendItem,
  MAX_QUEUE_LENGTH,
  moveItem,
  nextItem,
  queueItemOf,
  queueSummary,
  readQueue,
  removeItem,
  writeQueue,
  type QueueItem,
} from '@/utils/play-queue';

const FILE = 'file:///document/play-queue.json';
const item = (id: string, durationSeconds?: number): QueueItem => ({
  postId: id,
  title: `Video ${id}`,
  durationSeconds,
});
const ids = (items: readonly QueueItem[]) => items.map((queued) => queued.postId);
const saved = (): string[] => ids(readQueue());

describe('queueItemOf', () => {
  it('keeps what the queue lists and starts', () => {
    expect(
      queueItemOf({
        postId: 'a',
        title: 'A',
        channel: 'Tech',
        thumbnailUrl: 'https://img/a.jpg',
        durationSeconds: 90,
        extra: 'ignored',
      } as Parameters<typeof queueItemOf>[0]),
    ).toEqual({
      postId: 'a',
      title: 'A',
      channel: 'Tech',
      thumbnailUrl: 'https://img/a.jpg',
      durationSeconds: 90,
    });
  });
});

describe('appendItem', () => {
  it('adds at the end', () => {
    expect(ids(appendItem([item('a')], item('b')))).toEqual(['a', 'b']);
  });

  it('leaves a video that is queued already where it is', () => {
    const items = [item('a'), item('b')];
    expect(appendItem(items, item('a'))).toBe(items);
  });

  it('keeps the newest MAX_QUEUE_LENGTH, dropping the oldest', () => {
    const full = Array.from({ length: MAX_QUEUE_LENGTH }, (_, index) => item(`v${String(index)}`));
    const next = appendItem(full, item('new'));
    expect(next).toHaveLength(MAX_QUEUE_LENGTH);
    expect(next[0]?.postId).toBe('v1');
    expect(next.at(-1)?.postId).toBe('new');
  });

  it('does not drop anything just below the cap', () => {
    const almost = Array.from({ length: MAX_QUEUE_LENGTH - 1 }, (_, index) =>
      item(`v${String(index)}`),
    );
    const next = appendItem(almost, item('new'));
    expect(next).toHaveLength(MAX_QUEUE_LENGTH);
    expect(next[0]?.postId).toBe('v0');
  });
});

describe('removeItem', () => {
  it('removes only that video', () => {
    expect(ids(removeItem([item('a'), item('b'), item('c')], 'b'))).toEqual(['a', 'c']);
  });
});

describe('nextItem', () => {
  const abc = [item('a'), item('b'), item('c')];

  it('is the first video', () => {
    expect(nextItem(abc)?.postId).toBe('a');
  });

  it('skips the video that is playing', () => {
    expect(nextItem(abc, 'a')?.postId).toBe('b');
    expect(nextItem(abc, 'b')?.postId).toBe('a');
  });

  it('is nothing when only the playing video is queued, or nothing is', () => {
    expect(nextItem([item('a')], 'a')).toBeUndefined();
    expect(nextItem([])).toBeUndefined();
  });
});

describe('moveItem', () => {
  const abc = [item('a'), item('b'), item('c')];

  it.each([
    ['c', 'top', ['c', 'a', 'b']],
    ['b', 'top', ['b', 'a', 'c']],
    ['c', 'up', ['a', 'c', 'b']],
    ['b', 'up', ['b', 'a', 'c']],
    ['a', 'down', ['b', 'a', 'c']],
    ['b', 'down', ['a', 'c', 'b']],
  ] as const)('moves %s %s', (id, move, expected) => {
    expect(ids(moveItem(abc, id, move))).toEqual(expected);
  });

  it('leaves the queue as it is when the move changes nothing', () => {
    expect(moveItem(abc, 'a', 'top')).toBe(abc);
    expect(moveItem(abc, 'a', 'up')).toBe(abc);
    expect(moveItem(abc, 'c', 'down')).toBe(abc);
  });

  it('ignores a video that is not queued', () => {
    expect(moveItem(abc, 'zzz', 'top')).toBe(abc);
    expect(moveItem(abc, 'zzz', 'down')).toBe(abc);
    expect(moveItem([], 'a', 'up')).toEqual([]);
  });
});

describe('queueSummary', () => {
  it('counts one video in the singular, with no length when none is known', () => {
    expect(queueSummary([item('a')])).toBe('1 video');
  });

  it('counts several videos', () => {
    expect(queueSummary([item('a'), item('b')])).toBe('2 videos');
  });

  it('adds the total length of the videos whose duration is known', () => {
    expect(queueSummary([item('a', 600), item('b'), item('c', 1200)])).toBe('3 videos · 30 min');
  });

  it('shows hours and minutes', () => {
    expect(queueSummary([item('a', 4320)])).toBe('1 video · 1 h 12 min');
  });

  it('drops the minutes on a whole hour', () => {
    expect(queueSummary([item('a', 7200)])).toBe('1 video · 2 h');
  });

  it('counts under a minute as one minute', () => {
    expect(queueSummary([item('a', 20)])).toBe('1 video · 1 min');
  });

  it('rounds to the nearest minute', () => {
    expect(queueSummary([item('a', 89)])).toBe('1 video · 1 min');
    expect(queueSummary([item('a', 91)])).toBe('1 video · 2 min');
  });

  it('shows no length for an empty queue', () => {
    expect(queueSummary([])).toBe('0 videos');
  });
});

describe('saving the queue', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('writes a temporary copy first and moves it over the saved queue', () => {
    writeQueue([item('a')]);
    expect(mockFileSystem.files.has(`${FILE}.tmp`)).toBe(false);
    writeQueue([item('b')]);
    expect(saved()).toEqual(['b']);
    expect(mockFileSystem.files.has(`${FILE}.tmp`)).toBe(false);
  });

  it('keeps the previous saved queue when writing the new one fails', () => {
    jest.spyOn(console, 'error').mockImplementation();
    writeQueue([item('a')]);
    mockFileSystem.writeError = new Error('disk full');
    expect(() => {
      writeQueue([item('b')]);
    }).not.toThrow();
    mockFileSystem.writeError = null;
    expect(saved()).toEqual(['a']);
  });

  it('writes the queue to the documents directory and reads it back', () => {
    const items = [
      { ...item('a', 90), channel: 'Tech', thumbnailUrl: 'https://img/a.jpg' },
      item('b'),
    ];
    writeQueue(items);
    expect(mockFileSystem.files.has(FILE)).toBe(true);
    expect(readQueue()).toEqual(JSON.parse(JSON.stringify(items)));
  });

  it('deletes the file when the queue is empty', () => {
    writeQueue([item('a')]);
    writeQueue([]);
    expect(mockFileSystem.files.has(FILE)).toBe(false);
  });

  it('writing an empty queue with no file does nothing', () => {
    expect(() => {
      writeQueue([]);
    }).not.toThrow();
  });

  it('survives a file it cannot write', () => {
    const error = jest.spyOn(console, 'error').mockImplementation();
    mockFileSystem.writeError = new Error('disk full');
    expect(() => {
      writeQueue([item('a')]);
    }).not.toThrow();
    expect(error).toHaveBeenCalledWith('[PlayQueue] Could not save the queue', expect.any(Error));
  });

  it('reads an empty queue when nothing was saved', () => {
    expect(readQueue()).toEqual([]);
  });

  it('reads an empty queue from a damaged file', () => {
    const error = jest.spyOn(console, 'error').mockImplementation();
    mockFileSystem.files.set(FILE, '{nope');
    expect(readQueue()).toEqual([]);
    expect(error).toHaveBeenCalledWith(
      '[PlayQueue] Could not read the saved queue',
      expect.any(Error),
    );
  });

  it('reads an empty queue when the file is not a list', () => {
    mockFileSystem.files.set(FILE, JSON.stringify({ postId: 'a', title: 'A' }));
    expect(readQueue()).toEqual([]);
  });

  it('skips entries that are not queue items', () => {
    const good = { postId: 'a', title: 'A', channel: 'c', thumbnailUrl: 't', durationSeconds: 5 };
    mockFileSystem.files.set(
      FILE,
      JSON.stringify([
        good,
        null,
        'text',
        { title: 'no id' },
        { postId: 'x' },
        { postId: 1, title: 'A' },
        { postId: 'b', title: 2 },
        { postId: 'c', title: 'C', channel: 3 },
        { postId: 'd', title: 'D', thumbnailUrl: 3 },
        { postId: 'e', title: 'E', durationSeconds: '5' },
        { postId: 'f', title: 'F' },
      ]),
    );
    expect(ids(readQueue())).toEqual(['a', 'f']);
  });

  it('keeps the newest MAX_QUEUE_LENGTH of a longer saved queue', () => {
    const saved = Array.from({ length: MAX_QUEUE_LENGTH + 5 }, (_, index) => ({
      postId: `v${String(index)}`,
      title: 'T',
    }));
    mockFileSystem.files.set(FILE, JSON.stringify(saved));
    const read = readQueue();
    expect(read).toHaveLength(MAX_QUEUE_LENGTH);
    expect(read[0]?.postId).toBe('v5');
  });
});
