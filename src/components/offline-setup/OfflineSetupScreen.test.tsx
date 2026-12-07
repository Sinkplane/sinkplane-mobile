import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { OfflineSetupScreen } from '@/components/offline-setup/OfflineSetupScreen';
import type { LibraryCount } from '@/components/offline-setup/use-library-count';
import type { OfflineLevel, OfflinePreferences } from '@/utils/offline/offline-preferences';
import { libraryVideo } from '@test/library-helpers';

const mockRouter = { replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const mockSession: { token: string | null; creators: { id: string }[] | undefined } = {
  token: 'tok',
  creators: [{ id: 'c1' }],
};
jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => mockSession,
}));

const mockSaved = jest.fn<OfflinePreferences | null | undefined, []>();
const mockApply = {
  mutate: jest.fn<undefined, [unknown, { onSuccess: () => void }]>(),
  isPending: false,
  isError: false,
};
jest.mock('@/hooks/use-offline-preferences', () => ({
  useOfflinePreferences: () => mockSaved(),
  useApplyLibraryChoice: () => mockApply,
}));

const mockCount = jest.fn<LibraryCount, [OfflineLevel, string | null]>();
jest.mock('@/components/offline-setup/use-library-count', () => ({
  useLibraryCount: (level: OfflineLevel, since: string | null) => mockCount(level, since),
}));

const NOW = '2026-12-07T12:00:00.000Z';
const SINCE_6M = '2026-06-07T00:00:00.000Z';
const SINCE_1M = '2026-11-07T00:00:00.000Z';
const SINCE_1Y = '2025-12-07T00:00:00.000Z';
const SINCE_3Y = '2023-12-07T00:00:00.000Z';
const retry = jest.fn();

const COUNTS = [{ creatorId: 'c1', posts: [libraryVideo('a')], complete: true }];
const count = (overrides: Partial<LibraryCount> = {}): LibraryCount => ({
  status: 'done',
  estimate: { posts: 1234, bytes: 18 * 1024 * 1024 },
  counts: COUNTS,
  retry,
  ...overrides,
});

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW), doNotFake: ['setTimeout', 'clearTimeout'] });
  mockRouter.replace.mockReset();
  mockRouter.back.mockReset();
  mockSession.token = 'tok';
  mockSession.creators = [{ id: 'c1' }];
  mockSaved.mockReset().mockReturnValue(null);
  mockApply.mutate.mockReset();
  mockApply.isPending = false;
  mockApply.isError = false;
  retry.mockReset();
  mockCount.mockReset().mockReturnValue(count());
});

afterEach(() => {
  jest.useRealTimers();
});

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, bottom: 34, left: 0, right: 0 },
};
const wrapped = (
  <SafeAreaProvider initialMetrics={METRICS}>
    <OfflineSetupScreen />
  </SafeAreaProvider>
);
const renderScreen = () => render(wrapped);

const selected = (testID: string): boolean =>
  (screen.getByTestId(testID).props['accessibilityState'] as { checked: boolean }).checked;
const estimate = () => screen.getByTestId('offline-estimate');
const confirm = () => screen.getByTestId('offline-setup-confirm');

describe('OfflineSetupScreen › first run', () => {
  it('starts on the video list level and 6 months, and counts exactly that', async () => {
    await renderScreen();
    expect(screen.getByText('Offline support')).toBeTruthy();
    expect(selected('offline-level-metadata')).toBe(true);
    expect(selected('offline-level-none')).toBe(false);
    expect(selected('offline-level-comments')).toBe(false);
    expect(selected('offline-range-6m')).toBe(true);
    expect(mockCount).toHaveBeenLastCalledWith('metadata', SINCE_6M);
  });

  it('shows the post count and size, and offers to download that many posts', async () => {
    await renderScreen();
    expect(estimate()).toHaveTextContent('1,234 posts · about 18 MB', { exact: true });
    expect(confirm()).toHaveTextContent('Download 1,234 posts', { exact: true });
    expect(confirm()).toBeEnabled();
    expect(estimate().props['accessibilityRole']).toBe('text');
    expect(estimate()).toBeDisabled();
    expect(screen.getByText('How far back?')).toBeTruthy();
  });

  it('says 1 post for one', async () => {
    mockCount.mockReturnValue(count({ estimate: { posts: 1, bytes: 2_000 } }));
    await renderScreen();
    expect(estimate()).toHaveTextContent(/^1 post · about /);
    expect(confirm()).toHaveTextContent('Download 1 posts', { exact: true });
  });

  it('counts again for each range picked', async () => {
    await renderScreen();
    const ranges: [string, string | null][] = [
      ['1m', SINCE_1M],
      ['1y', SINCE_1Y],
      ['3y', SINCE_3Y],
      ['all', null],
      ['6m', SINCE_6M],
    ];
    for (const [range, since] of ranges) {
      await fireEvent.press(screen.getByTestId(`offline-range-${range}`));
      expect(selected(`offline-range-${range}`)).toBe(true);
      expect(mockCount).toHaveBeenLastCalledWith('metadata', since);
    }
  });

  it('counts again for the comments level', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('offline-level-comments'));
    expect(selected('offline-level-comments')).toBe(true);
    expect(selected('offline-level-metadata')).toBe(false);
    expect(mockCount).toHaveBeenLastCalledWith('comments', SINCE_6M);
  });

  it('while counting shows the posts so far and cannot be confirmed', async () => {
    mockCount.mockReturnValue(count({ status: 'counting', estimate: { posts: 12_345, bytes: 1 } }));
    await renderScreen();
    expect(estimate()).toHaveTextContent('Counting posts… 12,345 so far', { exact: true });
    expect(confirm()).toHaveTextContent('Counting posts…', { exact: true });
    expect(confirm()).toBeDisabled();
    expect(estimate()).toBeDisabled();
    await fireEvent.press(estimate());
    expect(retry).not.toHaveBeenCalled();
  });

  it('on a count error says so, and tapping the line retries', async () => {
    mockCount.mockReturnValue(count({ status: 'error' }));
    await renderScreen();
    expect(estimate()).toHaveTextContent('Couldn’t count the posts. Tap to try again.', {
      exact: true,
    });
    expect(estimate().props['accessibilityRole']).toBe('button');
    expect(confirm()).toBeDisabled();
    expect(confirm()).toHaveTextContent('Counting posts…', { exact: true });
    await fireEvent.press(estimate());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('with no connection (idle) asks to connect', async () => {
    mockCount.mockReturnValue(count({ status: 'idle' }));
    await renderScreen();
    expect(estimate()).toHaveTextContent('Connect to the internet to count the posts.', {
      exact: true,
    });
    expect(estimate().props['accessibilityRole']).toBe('text');
    expect(confirm()).toBeDisabled();
  });

  it('saves the level, the start date and what was counted, then enters the app', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('offline-level-comments'));
    await fireEvent.press(screen.getByTestId('offline-range-1y'));
    await fireEvent.press(confirm());

    expect(mockApply.mutate).toHaveBeenCalledTimes(1);
    const [choice, options] = mockApply.mutate.mock.calls[0] ?? [];
    expect(choice).toEqual({
      token: 'tok',
      preferences: { level: 'comments', since: SINCE_1Y },
      creators: [{ id: 'c1' }],
      counts: COUNTS,
    });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    options?.onSuccess();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('keeps everything with a null start date', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('offline-range-all'));
    await fireEvent.press(confirm());
    expect(mockApply.mutate.mock.calls[0]?.[0]).toMatchObject({
      preferences: { level: 'metadata', since: null },
    });
  });

  it('saves with empty token and creators when the session has none', async () => {
    mockSession.token = null;
    mockSession.creators = undefined;
    await renderScreen();
    await fireEvent.press(confirm());
    expect(mockApply.mutate.mock.calls[0]?.[0]).toMatchObject({ token: '', creators: [] });
  });
});

describe('OfflineSetupScreen › no offline support', () => {
  async function pickNone() {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('offline-level-none'));
  }

  it('hides the range and estimate, and continues without waiting for a count', async () => {
    mockCount.mockReturnValue(count({ status: 'idle' }));
    await pickNone();
    expect(selected('offline-level-none')).toBe(true);
    expect(screen.queryByText('How far back?')).toBeNull();
    expect(screen.queryByTestId('offline-estimate')).toBeNull();
    expect(screen.queryByTestId('offline-range-6m')).toBeNull();
    expect(confirm()).toHaveTextContent('Continue without offline support', { exact: true });
    expect(confirm()).toBeEnabled();
    expect(mockCount).toHaveBeenLastCalledWith('none', SINCE_6M);
  });

  it('saves none and enters the app', async () => {
    await pickNone();
    await fireEvent.press(confirm());
    const [choice, options] = mockApply.mutate.mock.calls[0] ?? [];
    expect(choice).toMatchObject({ preferences: { level: 'none' } });
    options?.onSuccess();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('OfflineSetupScreen › cancel', () => {
  it('the first run has to choose: no cancel button', async () => {
    await renderScreen();
    expect(screen.queryByTestId('offline-setup-cancel')).toBeNull();
    expect(screen.queryByText('Cancel')).toBeNull();
  });

  it.each([
    ['a library', { level: 'metadata', since: SINCE_6M }],
    ['none', { level: 'none', since: null }],
  ] as const)('from Settings with %s saved: goes back without saving', async (_name, saved) => {
    mockSaved.mockReturnValue(saved);
    await renderScreen();
    expect(screen.getByTestId('offline-setup-cancel')).toHaveTextContent('Cancel', {
      exact: true,
    });
    await fireEvent.press(screen.getByTestId('offline-setup-cancel'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockApply.mutate).not.toHaveBeenCalled();
  });

  it('is shown after the choice was changed, too', async () => {
    mockSaved.mockReturnValue({ level: 'metadata', since: SINCE_6M });
    await renderScreen();
    await fireEvent.press(screen.getByTestId('offline-level-none'));
    expect(screen.getByTestId('offline-setup-cancel')).toBeTruthy();
  });
});

describe('OfflineSetupScreen › saving', () => {
  it('shows Saving… and cannot be pressed again', async () => {
    mockApply.isPending = true;
    await renderScreen();
    expect(confirm()).toHaveTextContent('Saving…', { exact: true });
    expect(confirm()).toBeDisabled();
    await fireEvent.press(confirm());
    expect(mockApply.mutate).not.toHaveBeenCalled();
  });

  it('says when it could not save, and can try again', async () => {
    await renderScreen();
    expect(screen.queryByText('Couldn’t save that. Try again.')).toBeNull();

    mockApply.isError = true;
    await renderScreen();
    expect(screen.getByText('Couldn’t save that. Try again.')).toBeTruthy();
  });

  it('shows the save error and Saving… together while a retry is pending', async () => {
    mockApply.isError = true;
    mockApply.isPending = true;
    await renderScreen();
    expect(screen.getByText('Couldn’t save that. Try again.')).toBeTruthy();
    expect(confirm()).toHaveTextContent('Saving…', { exact: true });
  });
});

describe('OfflineSetupScreen › from Settings', () => {
  it.each([
    ['comments', SINCE_1Y, 'offline-range-1y'],
    ['metadata', null, 'offline-range-all'],
    ['metadata', SINCE_1M, 'offline-range-1m'],
    ['comments', SINCE_3Y, 'offline-range-3y'],
  ] as const)('starts on the saved %s since %s', async (level, since, range) => {
    mockSaved.mockReturnValue({ level, since });
    await renderScreen();
    expect(selected(`offline-level-${level}`)).toBe(true);
    expect(selected(range)).toBe(true);
    expect(mockCount).toHaveBeenLastCalledWith(level, since);
  });

  it('starts on none when that is what is saved', async () => {
    mockSaved.mockReturnValue({ level: 'none', since: null });
    await renderScreen();
    expect(selected('offline-level-none')).toBe(true);
    expect(screen.queryByTestId('offline-estimate')).toBeNull();
  });

  it('goes back (not into the app) once saved', async () => {
    mockSaved.mockReturnValue({ level: 'metadata', since: SINCE_6M });
    await renderScreen();
    await fireEvent.press(confirm());
    mockApply.mutate.mock.calls[0]?.[1].onSuccess();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('keeps the first choice while the preference reloads under it', async () => {
    mockSaved.mockReturnValue({ level: 'comments', since: SINCE_1Y });
    const view = await renderScreen();
    mockSaved.mockReturnValue(null);
    await view.rerender(wrapped);
    expect(selected('offline-level-comments')).toBe(true);
    expect(selected('offline-range-1y')).toBe(true);
  });
});
