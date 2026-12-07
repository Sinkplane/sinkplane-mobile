import type { SQLiteDatabase } from 'expo-sqlite';

import { makeComments, makeVideoPost } from '@test/fixtures';
import {
  fetchedUrls,
  freshLibraryDb,
  libraryVideo,
  mockFetch,
  type FakeResponse,
  postIdsMatching,
  series,
  syncFlags,
} from '@test/library-helpers';

import { readLibraryPost } from './offline-details';
import { savePosts } from './offline-posts';
import { syncPendingDetails } from './library-sync';

const TOKEN = 'tok';

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await freshLibraryDb();
});

describe('syncPendingDetails', () => {
  const noAbort = new AbortController().signal;

  /** The post details with one English caption track, as the post endpoint serves them. */
  const detailBody = (id: string): unknown => ({
    ...makeVideoPost(libraryVideo(id)),
    title: `Detail ${id}`,
    videoAttachments: [
      {
        textTracks: [{ language: 'en', kind: 'captions', src: `https://captions.test/${id}.vtt` }],
      },
    ],
  });

  const commentsBody = (url: URL, fail: boolean): FakeResponse =>
    fail
      ? { status: 500, text: 'down' }
      : { body: makeComments(url.searchParams.get('blogPost') ?? '', 2) };

  /** A fake post, caption and comment API; `failing` ids answer 500 on the post's details. */
  function serveDetails(failing: ReadonlySet<string> = new Set(), failComments = false) {
    const routes = new Map<string, (url: URL) => FakeResponse>([
      [
        '/api/v3/content/post',
        (url) => {
          const id = url.searchParams.get('id') ?? '';
          return failing.has(id) ? { status: 500, text: 'down' } : { body: detailBody(id) };
        },
      ],
      ['/api/v3/comment', (url) => commentsBody(url, failComments)],
    ]);
    return mockFetch((url) => {
      if (url.hostname === 'captions.test') {
        const id = url.pathname.slice(1).replace('.vtt', '');
        return { text: `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nspoken ${id}\n` };
      }
      return routes.get(url.pathname)?.(url);
    });
  }

  const postIdsRequested = (fetchMock: jest.Mock): string[] =>
    fetchedUrls(fetchMock)
      .filter((url) => url.pathname === '/api/v3/content/post')
      .map((url) => url.searchParams.get('id') ?? '');

  const commentRequests = (fetchMock: jest.Mock): number =>
    fetchedUrls(fetchMock).filter((url) => url.pathname === '/api/v3/comment').length;

  const run = (
    overrides: { withComments?: boolean; signal?: AbortSignal; onProgress?: () => void } = {},
  ) =>
    syncPendingDetails({
      db,
      token: TOKEN,
      withComments: overrides.withComments ?? false,
      signal: overrides.signal ?? noAbort,
      onProgress: overrides.onProgress ?? (() => undefined),
    });

  const syncedFlags = syncFlags;

  it('does nothing when no post is pending', async () => {
    const fetchMock = serveDetails();
    const onProgress = jest.fn();

    await run({ onProgress });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('syncs the newest posts first', async () => {
    await savePosts(db, series(5));
    const fetchMock = serveDetails();

    await run();

    expect(postIdsRequested(fetchMock)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
  });

  it('saves each post details and its caption text', async () => {
    await savePosts(db, series(2));
    serveDetails();

    await run();

    expect(syncedFlags()).toEqual([
      { id: 'p0', d: 1, c: 0 },
      { id: 'p1', d: 1, c: 0 },
    ]);
    expect((await readLibraryPost(db, 'p1'))?.post.title).toBe('Detail p1');
    expect(postIdsMatching('"spoken"')).toEqual(['p0', 'p1']);
  });

  it('keeps the details when the caption file cannot be fetched', async () => {
    await savePosts(db, series(1));
    mockFetch((url) =>
      url.pathname === '/api/v3/content/post'
        ? {
            body: {
              ...makeVideoPost(libraryVideo('p0')),
              title: 'Detail p0',
              videoAttachments: [
                { textTracks: [{ language: 'en', kind: 'captions', src: 'https://c.test/x.vtt' }] },
              ],
            },
          }
        : { status: 500, text: 'nope' },
    );

    await run();

    expect(syncedFlags()).toEqual([{ id: 'p0', d: 0, c: 0 }]);
    expect((await readLibraryPost(db, 'p0'))?.post.title).toBe('Detail p0');
  });

  it('leaves comments alone unless they are kept', async () => {
    await savePosts(db, series(2));
    const fetchMock = serveDetails();

    await run({ withComments: false });

    expect(commentRequests(fetchMock)).toBe(0);
    expect(syncedFlags()).toEqual([
      { id: 'p0', d: 1, c: 0 },
      { id: 'p1', d: 1, c: 0 },
    ]);
  });

  it('saves the comments too when they are kept', async () => {
    await savePosts(db, series(2));
    const fetchMock = serveDetails();

    await run({ withComments: true });

    expect(commentRequests(fetchMock)).toBe(2);
    expect(syncedFlags()).toEqual([
      { id: 'p0', d: 1, c: 1 },
      { id: 'p1', d: 1, c: 1 },
    ]);
    expect((await readLibraryPost(db, 'p0'))?.comments).toEqual(makeComments('p0', 2));
  });

  it('fetches the missing comments of posts whose details were already synced', async () => {
    await savePosts(db, series(2));
    serveDetails();
    await run({ withComments: false });

    const fetchMock = serveDetails();
    await run({ withComments: true });

    expect(commentRequests(fetchMock)).toBe(2);
    expect(syncedFlags()).toEqual([
      { id: 'p0', d: 1, c: 1 },
      { id: 'p1', d: 1, c: 1 },
    ]);
  });

  it('reports progress after every post, synced or skipped', async () => {
    await savePosts(db, series(4));
    serveDetails(new Set(['p1']));
    const onProgress = jest.fn();

    await run({ onProgress });

    expect(onProgress).toHaveBeenCalledTimes(4);
  });

  it('skips a failed post for the rest of the run, and goes on with the others', async () => {
    await savePosts(db, series(30));
    const fetchMock = serveDetails(new Set(['p0']));

    await run();

    const requested = postIdsRequested(fetchMock);
    expect(requested.filter((id) => id === 'p0')).toHaveLength(1);
    expect(requested).toHaveLength(30);
    expect(syncedFlags().filter((row) => row.d === 1)).toHaveLength(29);
    expect(syncedFlags()[0]).toEqual({ id: 'p0', d: 0, c: 0 });
  });

  it('gets past more failed posts than a batch holds', async () => {
    await savePosts(db, series(60));
    const odd = new Set(Array.from({ length: 30 }, (_, index) => `p${String(index * 2)}`));
    const fetchMock = serveDetails(odd);

    await run();

    expect(postIdsRequested(fetchMock)).toHaveLength(60);
    const synced = syncedFlags().filter((row) => row.d === 1);
    expect(synced).toHaveLength(30);
  });

  it('treats a post whose comments fail as failed, keeping its details', async () => {
    await savePosts(db, series(2));
    const fetchMock = serveDetails(new Set(), true);
    const onProgress = jest.fn();

    await run({ withComments: true, onProgress });

    expect(postIdsRequested(fetchMock)).toEqual(['p0', 'p1']);
    expect(syncedFlags()).toEqual([
      { id: 'p0', d: 1, c: 0 },
      { id: 'p1', d: 1, c: 0 },
    ]);
    expect(onProgress).toHaveBeenCalledTimes(2);
  });

  it('gives up after three failures in a row', async () => {
    await savePosts(db, series(10));
    const fetchMock = serveDetails(new Set(series(10).map((video) => video.id)));
    const onProgress = jest.fn();

    await run({ onProgress });

    expect(postIdsRequested(fetchMock)).toEqual(['p0', 'p1', 'p2']);
    expect(onProgress).toHaveBeenCalledTimes(3);
  });

  it('does not give up while failures are broken up by successes', async () => {
    await savePosts(db, series(9));
    const failing = new Set(['p0', 'p1', 'p3', 'p4', 'p6', 'p7']);
    const fetchMock = serveDetails(failing);

    await run();

    expect(postIdsRequested(fetchMock)).toHaveLength(9);
    expect(syncedFlags().filter((row) => row.d === 1)).toHaveLength(3);
  });

  it('stops when aborted, after the post it was on', async () => {
    await savePosts(db, series(5));
    const controller = new AbortController();
    const fetchMock = serveDetails();

    await run({
      signal: controller.signal,
      onProgress: () => {
        controller.abort();
      },
    });

    expect(postIdsRequested(fetchMock)).toEqual(['p0']);
  });

  it('does not start when already aborted', async () => {
    await savePosts(db, series(5));
    const controller = new AbortController();
    controller.abort();
    const fetchMock = serveDetails();

    await run({ signal: controller.signal });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
