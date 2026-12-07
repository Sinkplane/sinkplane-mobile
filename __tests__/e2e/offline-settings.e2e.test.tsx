/**
 * E2E: Settings › Offline library — the summary, reopening the wizard (with the saved choice, and
 * a Cancel), switching the library off (it is deleted, and stays deleted), and signing out.
 */
import {
  addOldPosts,
  launch,
  LIBRARY_DB,
  libraryRows,
  RECENT_POSTS,
  savedPreferences,
  untilLibrarySynced,
} from './helpers/offline-flows';
import { loadRuntime, type Runtime } from './helpers/runtime';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const row = () => rt.inTab('settings').getByTestId('settings-offline-support');
const confirm = () => rt.screen.getByTestId('offline-setup-confirm');
const checked = (testID: string): boolean =>
  (rt.screen.getByTestId(testID).props['accessibilityState'] as { checked: boolean }).checked;

async function openSettings(): Promise<void> {
  await rt.selectTab('settings');
  await rt.until(() => {
    expect(rt.selectedTab()).toBe('settings');
  });
}

async function openWizard(): Promise<void> {
  await openSettings();
  await rt.fireEvent.press(row());
  await rt.until(() => {
    expect(rt.screen.getByTestId('offline-setup')).toBeTruthy();
  });
}

async function untilWizardClosed(): Promise<void> {
  await rt.until(() => {
    expect(rt.screen.queryByTestId('offline-setup')).toBeNull();
  });
}

describe('the summary', () => {
  it('says Off when offline support is off', async () => {
    await launch(rt, { level: 'none', since: null });
    await rt.until(() => {
      expect(rt.listItemIds('videos-list').length).toBeGreaterThan(0);
    });
    await openSettings();
    expect(row()).toHaveTextContent('Offline libraryOff', { exact: true });
  });

  it('names the level, the start month and the saved posts', async () => {
    addOldPosts(rt);
    await launch(rt, { level: 'metadata', since: '2026-04-28T00:00:00.000Z' });
    await untilLibrarySynced(rt, false);
    await openSettings();
    await rt.until(() => {
      expect(row()).toHaveTextContent(
        'Offline libraryVideo list and details · since Apr 2026 · 40 posts',
        { exact: true },
      );
    });
  });

  it('says everything, and names the comments level', async () => {
    await launch(rt, { level: 'comments', since: null });
    await untilLibrarySynced(rt, true);
    await openSettings();
    await rt.until(() => {
      expect(row()).toHaveTextContent(
        `Offline libraryVideos, comments and reactions · everything · ${String(RECENT_POSTS)} posts`,
        { exact: true },
      );
    });
  });
});

describe('reopening the wizard', () => {
  it('starts on the saved choice and counts it', async () => {
    addOldPosts(rt);
    await launch(rt, { level: 'comments', since: null });
    await untilLibrarySynced(rt, true);
    await openWizard();

    expect(checked('offline-level-comments')).toBe(true);
    expect(checked('offline-level-metadata')).toBe(false);
    expect(checked('offline-range-all')).toBe(true);
    await rt.until(() => {
      expect(confirm()).toHaveTextContent('Download 43 posts', { exact: true });
    });
  });

  it('has a Cancel that leaves everything as it was', async () => {
    await launch(rt, { level: 'metadata', since: null });
    await untilLibrarySynced(rt, false);
    await openWizard();
    expect(rt.screen.getByTestId('offline-setup-cancel')).toHaveTextContent('Cancel', {
      exact: true,
    });

    await rt.fireEvent.press(rt.screen.getByTestId('offline-level-none'));
    await rt.fireEvent.press(rt.screen.getByTestId('offline-setup-cancel'));
    await untilWizardClosed();

    expect(rt.selectedTab()).toBe('settings');
    expect(savedPreferences(rt)).toEqual({ level: 'metadata', since: null });
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
  });

  it('goes back to Settings once a new choice is saved, trimming the library to it', async () => {
    addOldPosts(rt);
    await launch(rt, { level: 'metadata', since: null });
    await untilLibrarySynced(rt, false);
    expect(libraryRows(rt, 'posts')).toBe(43);
    await openWizard();

    await rt.fireEvent.press(rt.screen.getByTestId('offline-range-1y'));
    await rt.until(() => {
      expect(confirm()).toHaveTextContent('Download 41 posts', { exact: true });
    });
    await rt.fireEvent.press(confirm());
    await untilWizardClosed();

    expect(rt.selectedTab()).toBe('settings');
    expect(savedPreferences(rt)).toEqual({ level: 'metadata', since: '2025-10-28T00:00:00.000Z' });
    await rt.until(() => {
      expect(libraryRows(rt, 'posts')).toBe(41);
      expect(row()).toHaveTextContent(
        'Offline libraryVideo list and details · since Oct 2025 · 41 posts',
        { exact: true },
      );
    });
  });

  it('moving up to comments fetches the comments', async () => {
    await launch(rt, { level: 'metadata', since: null });
    await untilLibrarySynced(rt, false);
    expect(libraryRows(rt, 'comments')).toBe(0);
    await openWizard();

    await rt.fireEvent.press(rt.screen.getByTestId('offline-level-comments'));
    await rt.until(() => {
      expect(confirm()).toHaveTextContent(`Download ${String(RECENT_POSTS)} posts`, {
        exact: true,
      });
    });
    await rt.fireEvent.press(confirm());
    await untilWizardClosed();
    await untilLibrarySynced(rt, true);
    expect(libraryRows(rt, 'comments')).toBe(RECENT_POSTS * 3);
    expect(savedPreferences(rt)).toEqual({ level: 'comments', since: null });
  });
});

describe('switching offline support off', () => {
  /** Switches off from Settings; returns how many posts the library listed before that. */
  async function switchOff(): Promise<number> {
    await launch(rt, { level: 'comments', since: null });
    await untilLibrarySynced(rt, true);
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
    await openWizard();
    await rt.fireEvent.press(rt.screen.getByTestId('offline-level-none'));
    expect(confirm()).toHaveTextContent('Continue without offline support', { exact: true });
    const feedRequests = rt.api.requestsTo('/api/v3/content/creator').length;
    await rt.fireEvent.press(confirm());
    await untilWizardClosed();
    return feedRequests;
  }

  it('deletes the library and says Off', async () => {
    await switchOff();
    expect(savedPreferences(rt)?.level).toBe('none');
    expect(rt.sqlite.exists(LIBRARY_DB)).toBe(false);
    expect(libraryRows(rt, 'posts')).toBe(0);
    expect(rt.selectedTab()).toBe('settings');
    await rt.until(() => {
      expect(row()).toHaveTextContent('Offline libraryOff', { exact: true });
    });
  });

  it('sends the Videos tab back to the online feed, and the library stays deleted', async () => {
    const feedRequests = await switchOff();

    await rt.selectTab('index');
    await rt.until(() => {
      expect(rt.selectedTab()).toBe('index');
      expect(rt.api.requestsTo('/api/v3/content/creator').length).toBeGreaterThan(feedRequests);
      expect(rt.listItemIds('videos-list').length).toBeGreaterThan(0);
    });
    await rt.advanceTime(3000);

    expect(rt.screen.queryByTestId('library-sync-status')).toBeNull();
    expect(rt.sqlite.exists(LIBRARY_DB)).toBe(false);
  });

  it('opening a video afterwards does not bring the library back', async () => {
    await switchOff();
    await rt.selectTab('index');
    await rt.until(() => {
      expect(rt.listItemIds('videos-list').length).toBeGreaterThan(0);
    });
    const id = String(rt.listItemIds('videos-list')[0]);
    await rt.fireEvent.press(rt.screen.getByTestId(`video-list-item-${id}`));
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-title')).toBeTruthy();
    });
    await rt.advanceTime(3000);
    expect(rt.sqlite.exists(LIBRARY_DB)).toBe(false);
  });
});

describe('signing out', () => {
  it('deletes the library', async () => {
    await launch(rt, { level: 'comments', since: null });
    await untilLibrarySynced(rt, true);
    expect(libraryRows(rt, 'posts')).toBe(RECENT_POSTS);
    expect(libraryRows(rt, 'comments')).toBeGreaterThan(0);

    await openSettings();
    await rt.fireEvent.press(rt.inTab('settings').getByText('Sign Out'));
    await rt.until(() => {
      expect(rt.screen.getByText('Sign in to Floatplane')).toBeTruthy();
    });
    await rt.advanceTime(3000);

    expect(rt.sqlite.exists(LIBRARY_DB)).toBe(false);
    expect(libraryRows(rt, 'posts')).toBe(0);
  });

  it('does not delete anything when there is no library', async () => {
    await launch(rt, { level: 'none', since: null });
    await rt.until(() => {
      expect(rt.listItemIds('videos-list').length).toBeGreaterThan(0);
    });
    await openSettings();
    await rt.fireEvent.press(rt.inTab('settings').getByText('Sign Out'));
    await rt.until(() => {
      expect(rt.screen.getByText('Sign in to Floatplane')).toBeTruthy();
    });
    expect(rt.sqlite.exists(LIBRARY_DB)).toBe(false);
  });
});
