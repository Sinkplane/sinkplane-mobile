/**
 * E2E: the library while Floatplane can't be reached — a banner and a read-only list, no sync, the
 * list back when the connection returns, and a cold launch without a connection.
 */
import {
  alphabetical,
  ALL_POSTS_WITH_COMMENTS,
  goOffline as dropConnection,
  leaveAndReturn,
  listIds as listedIds,
  openSyncedLibrary as openLibrary,
  restoreLibrary,
  snapshotLibrary,
} from './helpers/offline-flows';
import { loadRuntime, type Runtime } from './helpers/runtime';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const GAMING_IDS = Array.from(
  { length: 13 },
  (_, i) => `ch-gaming-main-${String(i + 1).padStart(2, '0')}`,
);

const listIds = () => listedIds(rt);
const goOffline = () => dropConnection(rt);
const openSyncedLibrary = () => openLibrary(rt);

describe('offline', () => {
  it('keeps the list, with a banner that says it is read-only', async () => {
    await openSyncedLibrary();
    const ids = listIds();
    await goOffline();

    expect(listIds()).toEqual(ids);
    expect(rt.screen.getByTestId('offline-banner')).toHaveTextContent(
      "You're offlineHere's your offline library. It's read-only until you're back online. To get new videos, check your connection or mobile data settings.Try again",
      { exact: true },
    );
    expect(rt.screen.queryByTestId('library-sync-status')).toBeNull();
    expect(rt.screen.queryByTestId('offline-downloads')).toBeNull();
  });

  it('does not try to sync while offline, nor when returning to the tab', async () => {
    await openSyncedLibrary();
    await goOffline();
    const before = rt.api.requests.length;
    await leaveAndReturn(rt);
    await rt.advanceTime(2000);
    const sent = rt.api.requests
      .slice(before)
      .filter((request) => request.path === '/api/v3/content/creator');
    expect(sent).toEqual([]);
  });

  it('is back to normal, and syncs, when the connection returns', async () => {
    await openSyncedLibrary();
    await goOffline();

    rt.api.offline = false;
    await rt.act(() => {
      rt.network.online();
    });
    await rt.until(() => {
      expect(rt.screen.queryByTestId('offline-banner')).toBeNull();
    });
    expect(listIds()).toHaveLength(20);
  });
});

describe('launching offline', () => {
  /** A fresh app process on the same device storage, with no connection. */
  async function relaunchOffline(): Promise<void> {
    const library = snapshotLibrary(rt);
    const secure = [...rt.secureStore.entries()];
    await rt.screen.unmount();
    rt = loadRuntime();
    rt.notifications.mockNotifications.promptAnswer = 'denied';
    for (const [key, value] of secure) {
      rt.secureStore.set(key, value);
    }
    restoreLibrary(rt, library);
    rt.api.offline = true;
    await rt.act(() => {
      rt.network.offline();
    });
    await rt.renderApp();
    await rt.until(() => {
      expect(rt.screen.getByTestId('offline-banner')).toBeTruthy();
    });
  }

  it('lists the library with its creators, though Floatplane cannot be reached', async () => {
    await openSyncedLibrary();
    const ids = listIds();
    await relaunchOffline();

    expect(rt.screen.queryByText('Sign in to Floatplane')).toBeNull();
    expect(rt.selectedTab()).toBe('index');
    await rt.until(() => {
      expect(listIds()).toEqual(ids);
    });
    expect(rt.screen.getByTestId('offline-banner')).toHaveTextContent(
      /Here's your offline library/,
    );
    expect(rt.screen.queryByTestId('offline-downloads')).toBeNull();

    // The creator picker works from the creators the library saved.
    await rt.fireEvent.press(rt.screen.getByTestId('subscription-picker'));
    await rt.fireEvent.press(rt.screen.getByTestId('subscription-option-creator-gaming'));
    await rt.until(() => {
      expect(listIds()).toHaveLength(13);
    });
    expect(alphabetical(listIds())).toEqual(alphabetical(GAMING_IDS));
  });

  it('opens a post from the library on the video page', async () => {
    await openLibrary(rt, ALL_POSTS_WITH_COMMENTS);
    await relaunchOffline();
    await rt.until(() => {
      expect(listIds()).toContain('ch-tech-main-02');
    });
    await rt.fireEvent.press(rt.screen.getByTestId('video-list-item-ch-tech-main-02'));
    await rt.until(() => {
      expect(rt.screen.getByTestId('video-title')).toHaveTextContent('Main Channel Video 02');
      expect(rt.screen.getByTestId('comment-ch-tech-main-02-comment-1')).toBeTruthy();
    });
    expect(rt.screen.getByTestId('reaction-like')).toBeDisabled();
  });
});
