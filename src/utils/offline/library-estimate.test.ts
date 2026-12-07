import { formatBytes } from '@/utils/download-options';
import {
  libraryVideo,
  releasedAt,
  serveCreators,
  series,
  mockFetchFailing,
} from '@test/library-helpers';

import {
  backfillFromCount,
  describeEstimate,
  emptyCount,
  estimateLibrary,
  extendCount,
  postsInRange,
  type CreatorCount,
} from './library-estimate';

const CREATOR = 'creator-tech';
const live = (): AbortSignal => new AbortController().signal;
const ids = (count: CreatorCount): string[] => count.posts.map((video) => video.id);

describe('emptyCount', () => {
  it('has listed nothing yet', () => {
    expect(emptyCount('c1')).toEqual({ creatorId: 'c1', posts: [], complete: false });
  });
});

describe('extendCount', () => {
  it('lists a whole collection page by page when counting everything', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(45) });
    const onPage = jest.fn();

    const count = await extendCount('tok', emptyCount(CREATOR), {
      since: null,
      signal: live(),
      onPage,
    });

    expect(ids(count)).toEqual(ids({ ...count, posts: series(45) }));
    expect(count.complete).toBe(true);
    expect(count.creatorId).toBe(CREATOR);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(onPage.mock.calls.map(([page]) => (page as CreatorCount).posts.length)).toEqual([
      20, 40, 45,
    ]);
    expect(onPage.mock.calls.map(([page]) => (page as CreatorCount).complete)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('is complete after a short first page', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(7) });

    const count = await extendCount('tok', emptyCount(CREATOR), {
      since: null,
      signal: live(),
      onPage: jest.fn(),
    });

    expect(count.posts).toHaveLength(7);
    expect(count.complete).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops once the count reaches back past the start date', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(100) });

    const count = await extendCount('tok', emptyCount(CREATOR), {
      since: releasedAt(25),
      signal: live(),
      onPage: jest.fn(),
    });

    expect(count.posts).toHaveLength(40);
    expect(count.complete).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps paging while every post is inside the range', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(100) });

    const count = await extendCount('tok', emptyCount(CREATOR), {
      since: releasedAt(19),
      signal: live(),
      onPage: jest.fn(),
    });

    expect(count.posts).toHaveLength(40);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('continues an earlier count from where it stopped', async () => {
    const requested: number[] = [];
    serveCreators({ [CREATOR]: series(100) }, (_id, offset) => requested.push(offset));
    const earlier: CreatorCount = { creatorId: CREATOR, posts: series(20), complete: false };

    const count = await extendCount('tok', earlier, {
      since: releasedAt(45),
      signal: live(),
      onPage: jest.fn(),
    });

    expect(requested).toEqual([20, 40]);
    expect(ids(count)).toEqual(series(60).map((video) => video.id));
  });

  it('does not fetch when the count already covers the start date', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(100) });
    const earlier: CreatorCount = { creatorId: CREATOR, posts: series(40), complete: false };
    const onPage = jest.fn();

    const count = await extendCount('tok', earlier, {
      since: releasedAt(25),
      signal: live(),
      onPage,
    });

    expect(count).toBe(earlier);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onPage).not.toHaveBeenCalled();
  });

  it('does not fetch for a complete count, whatever the start date', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(100) });
    const earlier: CreatorCount = { creatorId: CREATOR, posts: series(5), complete: true };

    expect(
      await extendCount('tok', earlier, { since: null, signal: live(), onPage: jest.fn() }),
    ).toBe(earlier);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not start when already aborted', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(100) });
    const controller = new AbortController();
    controller.abort();

    const count = await extendCount('tok', emptyCount(CREATOR), {
      since: null,
      signal: controller.signal,
      onPage: jest.fn(),
    });

    expect(count.posts).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops after the page it was on when aborted', async () => {
    const fetchMock = serveCreators({ [CREATOR]: series(100) });
    const controller = new AbortController();

    const count = await extendCount('tok', emptyCount(CREATOR), {
      since: null,
      signal: controller.signal,
      onPage: () => {
        controller.abort();
      },
    });

    expect(count.posts).toHaveLength(20);
    expect(count.complete).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects when Floatplane fails', async () => {
    mockFetchFailing();

    await expect(
      extendCount('tok', emptyCount(CREATOR), { since: null, signal: live(), onPage: jest.fn() }),
    ).rejects.toThrow('offline');
  });
});

describe('postsInRange', () => {
  const count: CreatorCount = {
    creatorId: CREATOR,
    posts: [...series(5), libraryVideo('undated', { releaseDate: null })],
    complete: true,
  };

  it('keeps everything without a start date', () => {
    expect(postsInRange(count, null)).toHaveLength(6);
  });

  it('keeps posts at or after the start date, and drops undated ones', () => {
    expect(postsInRange(count, releasedAt(2)).map((video) => video.id)).toEqual(['p0', 'p1', 'p2']);
  });
});

describe('backfillFromCount', () => {
  it('continues from the number of posts listed', () => {
    const count: CreatorCount = { creatorId: CREATOR, posts: series(40), complete: false };

    expect(backfillFromCount(count, releasedAt(100))).toEqual({ offset: 40, done: false });
  });

  it('is done when the count reaches back past the start date', () => {
    const count: CreatorCount = { creatorId: CREATOR, posts: series(40), complete: false };

    expect(backfillFromCount(count, releasedAt(25))).toEqual({ offset: 40, done: true });
  });

  it('is done for a complete count', () => {
    const count: CreatorCount = { creatorId: CREATOR, posts: series(12), complete: true };

    expect(backfillFromCount(count, null)).toEqual({ offset: 12, done: true });
  });

  it('is not done for an empty, incomplete count', () => {
    expect(backfillFromCount(emptyCount(CREATOR), null)).toEqual({ offset: 0, done: false });
  });
});

describe('estimateLibrary', () => {
  const sized = [
    libraryVideo('a', { duration: 600, comments: 5 }),
    libraryVideo('b', { duration: 100, comments: 0 }),
  ];
  const listBytes = (videos: typeof sized): number =>
    videos.reduce((sum, video) => sum + JSON.stringify(video).length, 0);

  it('keeps nothing at the none level', () => {
    expect(estimateLibrary(sized, 'none')).toEqual({ posts: 0, bytes: 0 });
  });

  it('sizes the list entries, details and captions at the metadata level', () => {
    expect(estimateLibrary(sized, 'metadata')).toEqual({
      posts: 2,
      bytes: listBytes(sized) * 3 + 700 * 15,
    });
  });

  it('adds the comments at the comments level', () => {
    expect(estimateLibrary(sized, 'comments')).toEqual({
      posts: 2,
      bytes: listBytes(sized) * 3 + 700 * 15 + 5 * 700,
    });
  });

  it('counts at most 200 comments of a post', () => {
    const at = (comments: number) => [libraryVideo('a', { comments })];
    const bytesAt = (comments: number): number => estimateLibrary(at(comments), 'comments').bytes;
    const base = estimateLibrary(at(0), 'comments').bytes;
    const perComment = (comments: number): number =>
      (bytesAt(comments) -
        base -
        (JSON.stringify(at(comments)[0]).length - JSON.stringify(at(0)[0]).length) * 3) /
      700;

    expect(perComment(199)).toBe(199);
    expect(perComment(200)).toBe(200);
    expect(perComment(201)).toBe(200);
    expect(perComment(5000)).toBe(200);
  });

  it('is empty for no posts', () => {
    expect(estimateLibrary([], 'comments')).toEqual({ posts: 0, bytes: 0 });
  });
});

describe('describeEstimate', () => {
  it('says "1 post" for one', () => {
    expect(describeEstimate({ posts: 1, bytes: 0 })).toBe('1 post · about 0 B');
  });

  it('pluralises everything else, with thousands separators', () => {
    expect(describeEstimate({ posts: 0, bytes: 0 })).toBe('0 posts · about 0 B');
    expect(describeEstimate({ posts: 2, bytes: 0 })).toBe('2 posts · about 0 B');
    expect(describeEstimate({ posts: 1234, bytes: 0 })).toBe('1,234 posts · about 0 B');
    expect(describeEstimate({ posts: 1_234_567, bytes: 0 })).toBe('1,234,567 posts · about 0 B');
  });

  it('formats the size', () => {
    const bytes = 18 * 1024 * 1024;

    expect(describeEstimate({ posts: 3, bytes })).toBe(`3 posts · about ${formatBytes(bytes)}`);
    expect(formatBytes(bytes)).not.toBe('0 B');
  });
});
