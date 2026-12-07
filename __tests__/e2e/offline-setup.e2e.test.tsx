/**
 * E2E: the offline support wizard shown once after the first sign-in: what each choice shows
 * (post count and size), counting retries, and what confirming does (none → the online app;
 * metadata / comments → the library list).
 */
import { NETWORK_ERROR } from './helpers/mock-api-store';
import {
  addOldPosts,
  estimateText,
  launch,
  libraryRows,
  RANGE_POSTS,
  RECENT_POSTS,
  savedPreferences,
  untilLibrarySynced,
} from './helpers/offline-flows';
import { loadRuntime, type Runtime } from './helpers/runtime';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const estimate = () => rt.screen.getByTestId('offline-estimate');
const confirm = () => rt.screen.getByTestId('offline-setup-confirm');
const SIZE = /^(\d[\d,]*) posts · about (\d+(\.\d+)? (B|KB|MB|GB))$/;

async function untilCounted(posts: number): Promise<void> {
  await rt.until(() => {
    expect(confirm()).toHaveTextContent(`Download ${String(posts)} posts`, { exact: true });
  });
}

async function pressRange(range: keyof typeof RANGE_POSTS): Promise<void> {
  await rt.fireEvent.press(rt.screen.getByTestId(`offline-range-${range}`));
}

describe('first run', () => {
  it('shows the wizard before the tabs, starting on the video list and 6 months', async () => {
    await launch(rt, null);
    await rt.until(() => {
      expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
    });

    expect(rt.screen.getByText('Offline support')).toBeTruthy();
    expect(rt.screen.getByTestId('offline-level-metadata').props['accessibilityState']).toEqual({
      checked: true,
    });
    expect(rt.screen.getByTestId('offline-range-6m').props['accessibilityState']).toEqual({
      checked: true,
    });
    expect(rt.screen.queryByTestId('videos-list')).toBeNull();
    // The first run has to choose: there is nothing to cancel back to.
    expect(rt.screen.queryByTestId('offline-setup-cancel')).toBeNull();
    expect(rt.api.requestsTo('/api/v3/content/creator').length).toBeGreaterThan(0);
  });

  it('does not show the wizard again once a choice is saved', async () => {
    await launch(rt, { level: 'none', since: null });
    await rt.until(() => {
      expect(rt.listItemIds('videos-list').length).toBeGreaterThan(0);
    });
    expect(rt.screen.queryByTestId('offline-setup')).toBeNull();
  });

  it('no offline support: continues to the online app and saves the choice', async () => {
    await launch(rt, null);
    await rt.until(() => {
      expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
    });
    await rt.fireEvent.press(rt.screen.getByTestId('offline-level-none'));

    expect(rt.screen.queryByTestId('offline-estimate')).toBeNull();
    expect(rt.screen.queryByTestId('offline-range-6m')).toBeNull();
    expect(confirm()).toHaveTextContent('Continue without offline support', { exact: true });
    await rt.fireEvent.press(confirm());

    await rt.until(() => {
      expect(rt.selectedTab()).toBe('index');
      expect(rt.listItemIds('videos-list').length).toBeGreaterThan(0);
    });
    expect(rt.screen.queryByTestId('offline-setup')).toBeNull();
    expect(savedPreferences(rt)?.level).toBe('none');
    expect(libraryRows(rt, 'posts')).toBe(0);
    expect(rt.screen.queryByTestId('library-sync-status')).toBeNull();
  });
});

describe('counting', () => {
  beforeEach(() => {
    addOldPosts(rt);
  });

  it('counts the default range and shows the posts and the size', async () => {
    await launch(rt, null);
    await untilCounted(RANGE_POSTS['6m']);
    expect(estimateText(rt)).toMatch(SIZE);
    expect(estimateText(rt).startsWith(`${String(RANGE_POSTS['6m'])} posts · about `)).toBe(true);
    expect(estimate()).toBeDisabled();
  });

  it('counts again for every range, and the size follows the posts', async () => {
    await launch(rt, null);
    await untilCounted(RANGE_POSTS['6m']);

    for (const range of ['1m', '1y', '3y', 'all'] as const) {
      await pressRange(range);
      await untilCounted(RANGE_POSTS[range]);
      expect(estimateText(rt).startsWith(`${String(RANGE_POSTS[range])} posts · about `)).toBe(
        true,
      );
    }
  });

  it('going back to a shorter range filters what is already counted', async () => {
    await launch(rt, null);
    await untilCounted(RANGE_POSTS['6m']);
    await pressRange('all');
    await untilCounted(RANGE_POSTS.all);

    const listed = rt.api.requestsTo('/api/v3/content/creator').length;
    await pressRange('1m');
    await untilCounted(RANGE_POSTS['1m']);
    expect(rt.api.requestsTo('/api/v3/content/creator')).toHaveLength(listed);
  });

  it('the comments level counts the same posts', async () => {
    await launch(rt, null);
    await untilCounted(RANGE_POSTS['6m']);
    await rt.fireEvent.press(rt.screen.getByTestId('offline-level-comments'));
    await untilCounted(RANGE_POSTS['6m']);
    expect(estimateText(rt)).toMatch(SIZE);
  });

  it('a bigger range costs more space', async () => {
    await launch(rt, null);
    await pressRange('1m');
    await untilCounted(RANGE_POSTS['1m']);
    const small = estimateText(rt);
    await pressRange('all');
    await untilCounted(RANGE_POSTS.all);
    expect(estimateText(rt)).not.toBe(small);
  });

  it('while counting, the confirm button waits', async () => {
    rt.api.latencyMs = 500;
    await launch(rt, null);
    await rt.until(() => {
      expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
    });
    expect(confirm()).toHaveTextContent('Counting posts…', { exact: true });
    expect(confirm()).toBeDisabled();
    await rt.until(() => {
      expect(estimateText(rt)).toMatch(/^Counting posts… \d+ so far$/);
    });
    expect(confirm()).toBeDisabled();
    await untilCounted(RANGE_POSTS['6m']);
    expect(confirm()).toBeEnabled();
  });

  it('a failed count offers a retry that counts again', async () => {
    rt.api.failRequests('GET /api/v3/content/creator', { status: 500, body: {} });
    await launch(rt, null);
    await rt.until(() => {
      expect(estimateText(rt)).toBe('Couldn’t count the posts. Tap to try again.');
    });
    expect(confirm()).toBeDisabled();

    await rt.fireEvent.press(estimate());
    await untilCounted(RANGE_POSTS['6m']);
    expect(confirm()).toBeEnabled();
  });

  it('a network failure also offers a retry', async () => {
    rt.api.failRequests('GET /api/v3/content/creator', NETWORK_ERROR);
    await launch(rt, null);
    await rt.until(() => {
      expect(estimateText(rt)).toBe('Couldn’t count the posts. Tap to try again.');
    });
    await rt.fireEvent.press(estimate());
    await untilCounted(RANGE_POSTS['6m']);
  });
});

describe('confirming', () => {
  async function confirmChoice(posts: number): Promise<void> {
    await untilCounted(posts);
    await rt.fireEvent.press(confirm());
    await rt.until(() => {
      expect(rt.screen.queryByTestId('offline-setup')).toBeNull();
      expect(rt.selectedTab()).toBe('index');
    });
  }

  it('metadata: saves the choice and the counted posts, then lists them', async () => {
    addOldPosts(rt);
    await launch(rt, null);
    await rt.until(() => {
      expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
    });
    await pressRange('1y');
    await confirmChoice(RANGE_POSTS['1y']);

    expect(savedPreferences(rt)).toEqual({
      level: 'metadata',
      since: '2025-10-28T00:00:00.000Z',
    });
    await rt.until(() => {
      expect(rt.listItemIds('videos-list')).toHaveLength(20);
    });
    expect(libraryRows(rt, 'posts')).toBe(RANGE_POSTS['1y']);
    expect(libraryRows(rt, 'creators')).toBe(2);
    await untilLibrarySynced(rt, false);
    expect(libraryRows(rt, 'comments')).toBe(0);
  });

  it('comments: also keeps every post’s comments', async () => {
    await launch(rt, null);
    await rt.until(() => {
      expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
    });
    await rt.fireEvent.press(rt.screen.getByTestId('offline-level-comments'));
    await pressRange('all');
    await confirmChoice(RECENT_POSTS);

    expect(savedPreferences(rt)).toEqual({ level: 'comments', since: null });
    await untilLibrarySynced(rt, true);
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
    // The mock API serves 3 comments per post.
    expect(libraryRows(rt, 'comments')).toBe(RECENT_POSTS * 3);
  });

  it('a failed save keeps the wizard open to try again', async () => {
    await launch(rt, null);
    await untilCounted(RECENT_POSTS);
    rt.sqlite.failOpen = new Error('disk full');
    await rt.fireEvent.press(confirm());
    await rt.until(() => {
      expect(rt.screen.getByText('Couldn’t save that. Try again.')).toBeTruthy();
    });
    expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
    expect(savedPreferences(rt)).toBeUndefined();

    rt.sqlite.failOpen = undefined;
    await rt.fireEvent.press(confirm());
    await rt.until(() => {
      expect(rt.selectedTab()).toBe('index');
      expect(rt.screen.queryByTestId('offline-setup')).toBeNull();
    });
    expect(savedPreferences(rt)?.level).toBe('metadata');
  });
});
