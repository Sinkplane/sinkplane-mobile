/**
 * E2E: the Videos tab with offline support on — the list comes from the on-device library, which
 * syncs when the tab shows (new posts only), and shows its progress.
 */
import { FIXED_NOW, makeVideo, techCreator, techMainChannel } from '@test/fixtures';

import {
  addOldPosts,
  alphabetical,
  ALL_POSTS,
  ALL_POSTS_WITH_COMMENTS,
  launch,
  leaveAndReturn,
  libraryRows,
  listIds as listedIds,
  openSyncedLibrary as openLibrary,
  RECENT_POSTS,
  untilLibrarySynced,
  untilListed as untilListedCount,
} from './helpers/offline-flows';
import { loadRuntime, type Runtime } from './helpers/runtime';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const listIds = () => listedIds(rt);
const untilListed = (count: number) => untilListedCount(rt, count);
const openSyncedLibrary = () => openLibrary(rt);
const releaseOf = (id: string): string => rt.api.findVideo(id)?.releaseDate ?? '';

describe('the library list', () => {
  it('fills from the first sync, newest first, a page at a time', async () => {
    await openSyncedLibrary();

    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
    const first = listIds();
    expect(new Set(first).size).toBe(20);
    const dates = first.map(releaseOf);
    expect(dates).toEqual(alphabetical(dates).reverse());

    await rt.reachListEnd('videos-list');
    await untilListed(RECENT_POSTS);
    expect(new Set(listIds()).size).toBe(RECENT_POSTS);
  });

  it('opens a post on press, like the online list', async () => {
    await openSyncedLibrary();
    const id = String(listIds()[0]);
    await rt.fireEvent.press(rt.screen.getByTestId(`video-list-item-${id}`));
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-screen')).toBeTruthy();
    });
  });

  it('shows the sync status while it updates, then clears it', async () => {
    rt.api.latencyMs = 200;
    await launch(rt, ALL_POSTS);
    await rt.until(
      () => {
        expect(rt.screen.getByTestId('library-sync-status')).toHaveTextContent(
          /^Updating your offline library/,
        );
      },
      { maxFakeMs: 60_000, stepMs: 100 },
    );
    expect(rt.screen.queryByTestId('offline-banner')).toBeNull();
    await rt.until(
      () => {
        expect(rt.screen.queryByTestId('library-sync-status')).toBeNull();
      },
      { maxFakeMs: 300_000, stepMs: 500 },
    );
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
  });

  it('counts the posts still to go', async () => {
    rt.api.latencyMs = 200;
    await launch(rt, ALL_POSTS);
    await rt.until(
      () => {
        expect(rt.screen.getByTestId('library-sync-status')).toHaveTextContent(
          /^Updating your offline library: [\d,]+ posts to go…$/,
        );
      },
      { maxFakeMs: 60_000, stepMs: 100 },
    );
  });

  it('says so when the update failed', async () => {
    rt.api.failRequests('GET /api/v3/content/creator', { status: 500, body: {} }, { count: 50 });
    await launch(rt, ALL_POSTS);
    await rt.until(
      () => {
        expect(rt.screen.getByTestId('library-sync-status')).toHaveTextContent(
          "Couldn't update your offline library. Pull to retry.",
          { exact: true },
        );
      },
      { maxFakeMs: 60_000, stepMs: 100 },
    );
  });

  it('only keeps the posts inside the chosen range', async () => {
    addOldPosts(rt);
    await launch(rt, { level: 'metadata', since: '2026-04-28T00:00:00.000Z' });
    await untilLibrarySynced(rt, false);
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS + 1);
  });

  it('keeps the comments of every post at the comments level', async () => {
    await openLibrary(rt, ALL_POSTS_WITH_COMMENTS);
    expect(libraryRows(rt, 'comments')).toBe(RECENT_POSTS * 3);
  });
});

describe('syncing on focus', () => {
  const FRESH = 'fresh-post';

  function publishFreshPost(): void {
    const fresh = makeVideo(techCreator, techMainChannel, {
      id: FRESH,
      title: 'Fresh off the press',
      releaseDate: new Date(FIXED_NOW.getTime() + 60 * 60 * 1000).toISOString(),
    });
    rt.api.setChannelVideos(techCreator.id, techMainChannel.id, [
      fresh,
      ...rt.api.channelVideos(techMainChannel.id),
    ]);
  }

  it('a new post appears when the tab shows again', async () => {
    await openSyncedLibrary();
    expect(listIds()).not.toContain(FRESH);

    publishFreshPost();
    await leaveAndReturn(rt);
    await rt.until(
      () => {
        expect(listIds()[0]).toBe(FRESH);
      },
      { maxFakeMs: 30_000, stepMs: 100 },
    );
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS + 1);
  });

  it('asks only for posts newer than the newest one it has', async () => {
    await openSyncedLibrary();
    await rt.advanceTime(1000);
    publishFreshPost();
    const before = rt.api.requests.length;

    await leaveAndReturn(rt);
    await untilLibrarySynced(rt, false);
    await rt.until(
      () => {
        expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS + 1);
      },
      { maxFakeMs: 30_000, stepMs: 100 },
    );

    const sent = rt.api.requests.slice(before);
    const listed = sent.filter((request) => request.path === '/api/v3/content/creator');
    // One page per creator: the first page already holds a post it knows.
    expect(alphabetical(listed.map((request) => request.params.get('id') ?? ''))).toEqual([
      'creator-gaming',
      'creator-tech',
    ]);
    expect(listed.map((request) => request.params.get('fetchAfter'))).toEqual(['0', '0']);
    // Details only for the new post.
    const details = sent.filter((request) => request.path === '/api/v3/content/post');
    expect(details.map((request) => request.params.get('id'))).toEqual([FRESH]);
  });

  it('syncs nothing new when nothing was published', async () => {
    await openSyncedLibrary();
    await rt.advanceTime(1000);
    const before = rt.api.requests.length;
    await leaveAndReturn(rt);
    await rt.advanceTime(2000);
    const sent = rt.api.requests.slice(before);
    expect(sent.filter((request) => request.path === '/api/v3/content/post')).toEqual([]);
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
  });
});
