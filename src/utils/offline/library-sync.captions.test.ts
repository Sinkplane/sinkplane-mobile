import type { SQLiteDatabase } from 'expo-sqlite';

import { makeVideoPost } from '@test/fixtures';
import {
  fetchedUrls,
  freshLibraryDb,
  libraryVideo,
  mockFetch,
  postIdsMatching,
  series,
  syncFlags,
} from '@test/library-helpers';

import { savePosts } from './offline-posts';
import { syncPendingDetails } from './library-sync';

const TOKEN = 'tok';

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await freshLibraryDb();
});

describe('syncPendingDetails: captions that cannot be fetched', () => {
  const controller = new AbortController();
  const detailBody = (id: string): unknown => ({
    ...makeVideoPost(libraryVideo(id)),
    videoAttachments: [
      {
        textTracks: [{ language: 'en', kind: 'captions', src: `https://captions.test/${id}.vtt` }],
      },
    ],
  });

  /** A fake API: captions answer 500 while `captionsDown`, and `broken` posts fail outright. */
  function serve(captionsDown: (id: string) => boolean, broken: ReadonlySet<string> = new Set()) {
    return mockFetch((url) => {
      if (url.hostname === 'captions.test') {
        const id = url.pathname.slice(1).replace('.vtt', '');
        return captionsDown(id)
          ? { status: 500, text: 'down' }
          : { text: `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nspoken ${id}\n` };
      }
      const id = url.searchParams.get('id') ?? '';
      return broken.has(id) ? { status: 500, text: 'down' } : { body: detailBody(id) };
    });
  }

  const postRequests = (fetchMock: jest.Mock): string[] =>
    fetchedUrls(fetchMock)
      .filter((url) => url.pathname === '/api/v3/content/post')
      .map((url) => url.searchParams.get('id') ?? '');

  const run = (onProgress: () => void = () => undefined) =>
    syncPendingDetails({
      db,
      token: TOKEN,
      withComments: false,
      signal: controller.signal,
      onProgress,
    });

  it('retries the captions on the next run, then indexes them and marks the details synced', async () => {
    await savePosts(db, series(1));
    let down = true;
    serve(() => down);

    await run();
    expect(syncFlags()).toEqual([{ id: 'p0', d: 0, c: 0 }]);
    expect(postIdsMatching('"spoken"')).toEqual([]);

    down = false;
    await run();

    expect(syncFlags()).toEqual([{ id: 'p0', d: 1, c: 0 }]);
    expect(postIdsMatching('"spoken"')).toEqual(['p0']);
  });

  it('tries each post once per run, with no endless loop', async () => {
    await savePosts(db, series(30));
    const fetchMock = serve(() => true);
    const onProgress = jest.fn();

    await run(onProgress);

    expect(postRequests(fetchMock)).toEqual(series(30).map((video) => video.id));
    expect(onProgress).toHaveBeenCalledTimes(30);
    expect(syncFlags().every((row) => row.d === 0)).toBe(true);
  });

  it('does not count toward the three failures in a row, and resets the streak', async () => {
    await savePosts(db, series(6));
    // p0, p1 fail; p2 only its captions (resets the streak); p3, p4 fail; p5 is fine.
    const fetchMock = serve((id) => id === 'p2', new Set(['p0', 'p1', 'p3', 'p4']));

    await run();

    expect(postRequests(fetchMock)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    expect(syncFlags().map((row) => row.d)).toEqual([0, 0, 0, 0, 0, 1]);
  });
});
