import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LibraryVideos } from '@/components/videos/LibraryVideos';
import { OfflineDownloads } from '@/components/videos/OfflineDownloads';
import { useStopDownloadsOnSignOut } from '@/hooks/use-video-download';
import { AssDass, type Creator, type Video } from '@/shared';
import type { LibrarySyncStatus } from '@/utils/offline/library-sync-runner';
import type { OfflinePreferences } from '@/utils/offline/offline-preferences';
import { fixtureCreators, makeVideo, techCreator, techMainChannel } from '@test/fixtures';

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const mockRetry = jest.fn<Promise<void>, []>();
const mockSession = {
  token: 'tok',
  retry: (): Promise<void> => mockRetry(),
  subscriptions: [],
  setSubscription: jest.fn(),
  setCreator: jest.fn(),
};
const mockProgress = jest.fn();
jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => mockSession,
  useGetVideoProgress: (...args: unknown[]): unknown => mockProgress(...args),
}));

const mockOffline = jest.fn<boolean, []>();
jest.mock('@/hooks/use-offline', () => ({
  useIsOffline: () => mockOffline(),
  useNetworkAvailable: () => !mockOffline(),
}));

const mockCreators = jest.fn<Creator[] | undefined, []>();
const mockFeed = jest.fn();
const mockSyncStatus = jest.fn<LibrarySyncStatus, []>();
const mockSyncOnFocus = jest.fn();
const mockSync = jest.fn();
jest.mock('@/hooks/use-library', () => ({
  useLibraryCreators: () => mockCreators(),
  useLibraryFeed: (...args: unknown[]): unknown => mockFeed(...args),
  useLibrarySyncStatus: () => mockSyncStatus(),
  useSyncLibraryOnFocus: (...args: unknown[]): unknown => {
    mockSyncOnFocus(...args);
    return mockSync;
  },
}));

jest.mock('@/components/videos/OfflineDownloads');

const IDLE: LibrarySyncStatus = { running: false, pending: 0, error: undefined, version: 0 };
const PREFERENCES: OfflinePreferences = { level: 'comments', since: null };
const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, bottom: 34, left: 0, right: 0 },
};

const video = (id: string): Video =>
  makeVideo(techCreator, techMainChannel, { id, title: `Title ${id}` });

const fetchNextPage = jest.fn();
const feedOf = (overrides: Record<string, unknown> = {}) => ({
  videos: [video('a'), video('b')],
  isLoading: false,
  error: null,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage,
  ...overrides,
});

let client: QueryClient;

beforeEach(() => {
  jest.mocked(OfflineDownloads).mockReturnValue(<Text testID="offline-downloads">Downloads</Text>);
  mockRouter.push.mockReset();
  mockRetry.mockReset().mockResolvedValue(undefined);
  mockProgress.mockReset().mockReturnValue({ data: undefined });
  mockOffline.mockReset().mockReturnValue(false);
  mockCreators.mockReset().mockReturnValue(fixtureCreators);
  mockFeed.mockReset().mockReturnValue(feedOf());
  mockSyncStatus.mockReset().mockReturnValue(IDLE);
  mockSyncOnFocus.mockReset();
  mockSync.mockReset();
  fetchNextPage.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  client.clear();
  jest.useRealTimers();
  await renderHook(() => {
    useStopDownloadsOnSignOut(false);
  });
});

const renderLibrary = () =>
  render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={METRICS}>
        <LibraryVideos preferences={PREFERENCES} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );

const listIds = () =>
  screen.queryAllByTestId(/^video-list-item-/).map((item) => String(item.props['testID']));
const syncLine = () => screen.queryByTestId('library-sync-status');
interface ListProps {
  refreshControl: { props: { refreshing: boolean; onRefresh: () => void } };
  onEndReached: () => void;
}
const listProps = () => screen.getByTestId('videos-list').props as ListProps;

describe('LibraryVideos › the list', () => {
  it('lists the library’s posts under the controls', async () => {
    await renderLibrary();
    expect(listIds()).toEqual(['video-list-item-a', 'video-list-item-b']);
    expect(screen.getByText('Title a')).toBeTruthy();
    expect(screen.getByTestId('subscription-picker')).toBeTruthy();
    expect(screen.getByTestId('video-search-toggle')).toBeTruthy();
  });

  it('asks for every creator, newest first, with no search to begin with', async () => {
    await renderLibrary();
    expect(mockFeed).toHaveBeenLastCalledWith({
      creatorIds: fixtureCreators.map((creator) => creator.id),
      channel: undefined,
      search: undefined,
      sort: AssDass.DESC,
    });
  });

  it('syncs on focus with the saved preferences', async () => {
    await renderLibrary();
    expect(mockSyncOnFocus).toHaveBeenCalledWith(PREFERENCES);
  });

  it('narrows the feed to a creator and flips the sort', async () => {
    await renderLibrary();
    await fireEvent.press(screen.getByTestId('subscription-picker'));
    await fireEvent.press(screen.getByTestId(`subscription-option-${techCreator.id}`));
    expect(mockFeed).toHaveBeenLastCalledWith(
      expect.objectContaining({ creatorIds: [techCreator.id], channel: undefined }),
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Sorted by newest first. Tap to change.' }),
    );
    expect(mockFeed).toHaveBeenLastCalledWith(expect.objectContaining({ sort: AssDass.ASC }));
  });

  it('searches the library once typing settles', async () => {
    jest.useFakeTimers();
    await renderLibrary();
    await fireEvent.press(screen.getByTestId('video-search-toggle'));
    await fireEvent.changeText(screen.getByTestId('video-search-input'), ' lab ');
    expect(mockFeed).toHaveBeenLastCalledWith(expect.objectContaining({ search: undefined }));
    await act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockFeed).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'lab' }));
  });

  it('loads the next page near the end, only when there is one', async () => {
    await renderLibrary();
    await act(() => {
      listProps().onEndReached();
    });
    expect(fetchNextPage).not.toHaveBeenCalled();

    mockFeed.mockReturnValue(feedOf({ hasNextPage: true }));
    await renderLibrary();
    await act(() => {
      listProps().onEndReached();
    });
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('looks up watch progress with the token online, without it offline', async () => {
    await renderLibrary();
    expect(mockProgress).toHaveBeenLastCalledWith('tok', ['a', 'b']);

    mockOffline.mockReturnValue(true);
    await renderLibrary();
    expect(mockProgress).toHaveBeenLastCalledWith(undefined, ['a', 'b']);
  });
});

describe('LibraryVideos › empty and loading', () => {
  const emptyFeed = (overrides: Record<string, unknown> = {}) =>
    mockFeed.mockReturnValue(feedOf({ videos: [], ...overrides }));

  it('says there are no videos', async () => {
    emptyFeed();
    await renderLibrary();
    expect(screen.getByText('No videos found.')).toBeTruthy();
  });

  it('shows a spinner while the list loads', async () => {
    emptyFeed({ isLoading: true });
    await renderLibrary();
    expect(screen.queryByText('No videos found.')).toBeNull();
  });

  it('treats an empty library during the first sync as loading', async () => {
    emptyFeed();
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true, pending: 5 });
    await renderLibrary();
    expect(screen.queryByText('No videos found.')).toBeNull();
  });

  it('a running sync does not hide posts that are there', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true });
    await renderLibrary();
    expect(listIds()).toHaveLength(2);
  });

  it('shows a read error', async () => {
    emptyFeed({ error: new Error('db locked') });
    await renderLibrary();
    expect(screen.getByText('Error loading videos: db locked')).toBeTruthy();
  });

  it('names the search that found nothing', async () => {
    jest.useFakeTimers();
    emptyFeed();
    await renderLibrary();
    await fireEvent.press(screen.getByTestId('video-search-toggle'));
    await fireEvent.changeText(screen.getByTestId('video-search-input'), 'zzz');
    await act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.getByText('No videos found for “zzz”.')).toBeTruthy();
  });

  it('while the creators are unknown online, waits on a spinner', async () => {
    mockCreators.mockReturnValue(undefined);
    await renderLibrary();
    expect(screen.getByTestId('videos-loading')).toBeTruthy();
    expect(screen.queryByTestId('videos-list')).toBeNull();
    expect(screen.queryByTestId('offline-downloads')).toBeNull();
  });

  it('while the creators are unknown offline, shows the downloads', async () => {
    mockCreators.mockReturnValue(undefined);
    mockOffline.mockReturnValue(true);
    await renderLibrary();
    expect(screen.getByTestId('offline-downloads')).toBeTruthy();
    expect(screen.queryByTestId('videos-loading')).toBeNull();
    expect(screen.queryByTestId('videos-list')).toBeNull();
  });
});

describe('LibraryVideos › online sync status', () => {
  it('shows nothing while idle', async () => {
    await renderLibrary();
    expect(syncLine()).toBeNull();
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });

  it('says it is updating', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true });
    await renderLibrary();
    expect(syncLine()).toHaveTextContent('Updating your offline library…', { exact: true });
  });

  it('counts the posts to go', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true, pending: 1234 });
    await renderLibrary();
    expect(syncLine()).toHaveTextContent('Updating your offline library: 1,234 posts to go…', {
      exact: true,
    });
  });

  it('says when the update failed', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, error: 'x' });
    await renderLibrary();
    expect(syncLine()).toHaveTextContent("Couldn't update your offline library. Pull to retry.", {
      exact: true,
    });
  });

  it('the error is hidden while a new sync runs', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true, error: 'x' });
    await renderLibrary();
    expect(syncLine()).toHaveTextContent('Updating your offline library…', { exact: true });
  });

  it('pull-to-refresh syncs, and never shows a spinner of its own', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true });
    await renderLibrary();
    const { refreshing, onRefresh } = listProps().refreshControl.props;
    expect(refreshing).toBe(false);
    onRefresh();
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockRetry).not.toHaveBeenCalled();
  });
});

describe('LibraryVideos › offline', () => {
  beforeEach(() => {
    mockOffline.mockReturnValue(true);
  });

  it('keeps the list and says it is read-only', async () => {
    await renderLibrary();
    expect(listIds()).toEqual(['video-list-item-a', 'video-list-item-b']);
    expect(screen.getByTestId('offline-banner')).toHaveTextContent(
      "You're offlineHere's your offline library. It's read-only until you're back online. To get new videos, check your connection or mobile data settings.Try again",
      { exact: true },
    );
  });

  it('shows the banner instead of the sync line', async () => {
    mockSyncStatus.mockReturnValue({ ...IDLE, running: true });
    await renderLibrary();
    expect(syncLine()).toBeNull();
  });

  it('Try again and pull-to-refresh retry the session, not the sync', async () => {
    await renderLibrary();
    await fireEvent.press(screen.getByTestId('offline-retry'));
    expect(mockRetry).toHaveBeenCalledTimes(1);

    listProps().refreshControl.props.onRefresh();
    expect(mockRetry).toHaveBeenCalledTimes(2);
    expect(mockSync).not.toHaveBeenCalled();
  });
});
