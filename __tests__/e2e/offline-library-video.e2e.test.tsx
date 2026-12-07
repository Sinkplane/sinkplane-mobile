/**
 * E2E: the video page of a post in the offline library — offline it shows the library's saved
 * details and comments (reactions off); online, opening it refreshes what the library saved.
 */
import type { OfflinePreferences } from '@/utils/offline/offline-preferences';
import { makeComments, makeVideoPost } from '@test/fixtures';

import {
  addOldPosts,
  goOffline,
  launch,
  LIBRARY_DB,
  libraryRows,
  untilLibrarySynced,
} from './helpers/offline-flows';
import { loadRuntime, type Runtime } from './helpers/runtime';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const POST = 'ch-tech-main-02';
const comment = (n: number) => `comment-${POST}-comment-${String(n)}`;
const METADATA = { level: 'metadata', since: null } as const;
const COMMENTS = { level: 'comments', since: null } as const;

const commentRows = (postId = POST): number =>
  (
    rt.sqlite
      .raw(LIBRARY_DB)
      .prepare('SELECT COUNT(*) AS n FROM comments WHERE post_id = ?')
      .get(postId) as { n: number }
  ).n;
const detailOf = (postId = POST): { title: string } | undefined => {
  const row = rt.sqlite
    .raw(LIBRARY_DB)
    .prepare('SELECT detail_json AS detail FROM posts WHERE id = ?')
    .get(postId) as { detail: string | null } | undefined;
  const detail = row?.detail;
  return detail === undefined || detail === null
    ? undefined
    : (JSON.parse(detail) as { title: string });
};

async function openLibrary(prefs: OfflinePreferences): Promise<void> {
  await launch(rt, prefs);
  await untilLibrarySynced(rt, prefs.level === 'comments');
  await rt.until(() => {
    expect(rt.listItemIds('videos-list')).toContain(POST);
  });
}

async function openFromList(): Promise<void> {
  await rt.fireEvent.press(rt.screen.getByTestId(`video-list-item-${POST}`));
  await rt.until(() => {
    expect(rt.screen.getByTestId('video-title')).toBeTruthy();
  });
}

describe('offline', () => {
  it('shows the saved title, description and comments, with every reaction disabled', async () => {
    rt.api.comments.set(POST, makeComments(POST, 4));
    await openLibrary(COMMENTS);
    await goOffline(rt);
    await openFromList();

    expect(rt.screen.getByTestId('video-title')).toHaveTextContent('Main Channel Video 02');
    expect(rt.screen.getByTestId('post-description')).toBeTruthy();
    await rt.until(() => {
      expect(rt.screen.getByTestId(comment(4))).toBeTruthy();
    });
    for (const n of [1, 2, 3, 4]) {
      expect(rt.screen.getByTestId(comment(n))).toHaveTextContent(
        new RegExp(`Comment number ${String(n)} on ${POST}`),
      );
      expect(rt.screen.getByTestId(`${comment(n)}-like`)).toBeDisabled();
    }
    expect(rt.screen.queryByTestId(comment(5))).toBeNull();
    expect(rt.screen.getByTestId('reaction-like')).toBeDisabled();
    expect(rt.screen.getByTestId('reaction-dislike')).toBeDisabled();
    expect(rt.screen.queryByText(/Couldn't load/)).toBeNull();
    expect(rt.api.requestsTo('/api/v3/content/like')).toEqual([]);
  });

  it('shows the saved reaction counts', async () => {
    const [video] = [rt.api.findVideo(POST)];
    if (video === undefined) {
      throw new Error('missing post');
    }
    rt.api.posts.set(POST, makeVideoPost(video, { likes: 1234, dislikes: 56 }));
    await openLibrary(COMMENTS);
    await goOffline(rt);
    await openFromList();
    await rt.until(() => {
      expect(rt.screen.getByTestId('reaction-like-count')).toHaveTextContent('1.2K');
    });
    expect(rt.screen.getByTestId('reaction-dislike-count')).toHaveTextContent('56');
  });

  it('with only the list and details kept, there are no comments to show', async () => {
    await openLibrary(METADATA);
    await goOffline(rt);
    await openFromList();

    expect(rt.screen.getByTestId('video-title')).toHaveTextContent('Main Channel Video 02');
    expect(rt.screen.queryByTestId(comment(1))).toBeNull();
    expect(rt.screen.queryByText(/Couldn't load/)).toBeNull();
    expect(rt.screen.getByTestId('reaction-like')).toBeDisabled();
  });
});

describe('online', () => {
  it('refreshes the saved details and comments when the page opens', async () => {
    rt.api.comments.set(POST, makeComments(POST, 3));
    await openLibrary(COMMENTS);
    expect(commentRows()).toBe(3);
    expect(detailOf()?.title).toBe('Main Channel Video 02');

    const video = rt.api.findVideo(POST);
    if (video === undefined) {
      throw new Error('missing post');
    }
    rt.api.posts.set(POST, makeVideoPost(video, { title: 'Renamed after release' }));
    rt.api.comments.set(POST, makeComments(POST, 5));
    await openFromList();
    await rt.until(() => {
      expect(commentRows()).toBe(5);
      expect(detailOf()?.title).toBe('Renamed after release');
    });
    // Only this post's comments changed.
    expect(commentRows('ch-tech-main-03')).toBe(3);
  });

  it('keeps no comments at the list and details level', async () => {
    await openLibrary(METADATA);
    await openFromList();
    await rt.until(() => {
      expect(rt.screen.getByTestId(comment(1))).toBeTruthy();
    });
    await rt.advanceTime(1000);
    expect(libraryRows(rt, 'comments')).toBe(0);
  });

  it('does not add a post the library does not hold', async () => {
    addOldPosts(rt);
    await launch(rt, { level: 'metadata', since: '2026-04-28T00:00:00.000Z' });
    await untilLibrarySynced(rt, false);
    const before = libraryRows(rt, 'posts');

    await rt.act(() => {
      rt.router.push({ pathname: '/video/[id]', params: { id: 'old-5-years' } });
    });
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-title')).toHaveTextContent('Archive old-5-years');
    });
    await rt.advanceTime(1000);
    expect(libraryRows(rt, 'posts')).toBe(before);
  });

  it('a failed refresh leaves the saved copy alone', async () => {
    rt.api.comments.set(POST, makeComments(POST, 3));
    await openLibrary(COMMENTS);
    rt.api.failRequests('GET /api/v3/comment', { status: 500, body: {} }, { count: 20 });
    await openFromList();
    await rt.advanceTime(2000);
    expect(commentRows()).toBe(3);
  });
});
