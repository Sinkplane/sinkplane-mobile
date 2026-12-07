import { fireEvent, render, screen } from '@testing-library/react-native';

import { OfflineSupportRow } from '@/components/settings/OfflineSupportRow';
import type { OfflinePreferences } from '@/utils/offline/offline-preferences';

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const mockPreferences = jest.fn<OfflinePreferences | null | undefined, []>();
jest.mock('@/hooks/use-offline-preferences', () => ({
  useOfflinePreferences: () => mockPreferences(),
}));

const mockPostCount = jest.fn<number | undefined, [boolean]>();
jest.mock('@/hooks/use-library', () => ({
  useLibraryPostCount: (enabled: boolean) => mockPostCount(enabled),
}));

beforeEach(() => {
  mockRouter.push.mockReset();
  mockPreferences.mockReset().mockReturnValue(null);
  mockPostCount.mockReset().mockReturnValue(undefined);
});

const SINCE = '2026-06-01T00:00:00.000Z';

const row = () => screen.getByTestId('settings-offline-support');

describe('OfflineSupportRow', () => {
  it.each([
    ['not chosen yet', null],
    ['still being read', undefined],
    ['none', { level: 'none', since: null } as const],
  ])('says Off when the choice is %s', async (_name, preferences) => {
    mockPreferences.mockReturnValue(preferences);
    await render(<OfflineSupportRow />);
    expect(row()).toHaveTextContent('Offline libraryOff', { exact: true });
  });

  it('only counts the library posts when it is kept', async () => {
    await render(<OfflineSupportRow />);
    expect(mockPostCount).toHaveBeenLastCalledWith(false);

    mockPreferences.mockReturnValue({ level: 'metadata', since: SINCE });
    await render(<OfflineSupportRow />);
    expect(mockPostCount).toHaveBeenLastCalledWith(true);
  });

  it('summarises the level, the start month and the post count', async () => {
    mockPreferences.mockReturnValue({ level: 'metadata', since: SINCE });
    mockPostCount.mockReturnValue(1234);
    await render(<OfflineSupportRow />);
    expect(row()).toHaveTextContent(
      'Offline libraryVideo list and details · since Jun 2026 · 1,234 posts',
      { exact: true },
    );
  });

  it('names the comments level and says everything for no start date', async () => {
    mockPreferences.mockReturnValue({ level: 'comments', since: null });
    mockPostCount.mockReturnValue(2);
    await render(<OfflineSupportRow />);
    expect(row()).toHaveTextContent(
      'Offline libraryVideos, comments and reactions · everything · 2 posts',
      { exact: true },
    );
  });

  it('says 1 post, and omits the count while it is unknown', async () => {
    mockPreferences.mockReturnValue({ level: 'metadata', since: null });
    mockPostCount.mockReturnValue(1);
    await render(<OfflineSupportRow />);
    expect(row()).toHaveTextContent('Offline libraryVideo list and details · everything · 1 post', {
      exact: true,
    });

    mockPostCount.mockReturnValue(undefined);
    await render(<OfflineSupportRow />);
    expect(screen.getAllByText('Video list and details · everything')).toHaveLength(1);
  });

  it('counts the start month in UTC', async () => {
    mockPreferences.mockReturnValue({ level: 'metadata', since: '2026-03-01T00:00:00.000Z' });
    await render(<OfflineSupportRow />);
    expect(row()).toHaveTextContent('Offline libraryVideo list and details · since Mar 2026', {
      exact: true,
    });
  });

  it('reopens the wizard on press', async () => {
    await render(<OfflineSupportRow />);
    await fireEvent.press(screen.getByTestId('settings-offline-support'));
    expect(mockRouter.push).toHaveBeenCalledWith('/offline-setup');
  });
});
