import { act, renderHook } from '@testing-library/react-native';

import { useClearLibraryOnSignOut, useSyncLibraryOnFocus } from '@/hooks/use-library';
import type { Creator } from '@/shared';
import { createQueryWrapper } from '@test/query-wrapper';
import { gamingCreator, techCreator } from '@test/fixtures';
import { mockNetwork } from '@test/mocks/expo-network';

import type { OfflinePreferences } from '@/utils/offline/offline-preferences';

interface MockSession {
  token: string | null | undefined;
  creators: Creator[] | undefined;
  offline: boolean;
}

let mockSession: MockSession;
const mockSyncLibrary = jest.fn((_job: unknown) => Promise.resolve());
const mockClearLibrary = jest.fn(() => Promise.resolve());

jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => mockSession,
}));

jest.mock('@/utils/offline/library-sync-runner', () => ({
  ...jest.requireActual<object>('@/utils/offline/library-sync-runner'),
  syncLibrary: (job: unknown) => mockSyncLibrary(job),
  clearLibrary: () => mockClearLibrary(),
}));

// The list gains focus when it mounts (and again when the effect's dependencies change).
jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  useFocusEffect: jest.requireActual<{ useFocusEffectDouble: (effect: () => void) => void }>(
    '@test/focus-effect',
  ).useFocusEffectDouble,
}));

beforeEach(() => {
  mockSession = { token: 'tok', creators: [techCreator, gamingCreator], offline: false };
});

describe('useSyncLibraryOnFocus', () => {
  const preferences: OfflinePreferences = { level: 'metadata', since: null };

  it('syncs when the list gains focus, online', async () => {
    await renderHook(() => useSyncLibraryOnFocus(preferences));

    expect(mockSyncLibrary).toHaveBeenCalledTimes(1);
    expect(mockSyncLibrary).toHaveBeenCalledWith({
      token: 'tok',
      preferences,
      creators: [techCreator, gamingCreator],
    });
  });

  it('syncs when the connection is reported reachable', async () => {
    mockNetwork.online();

    await renderHook(() => useSyncLibraryOnFocus(preferences));

    expect(mockSyncLibrary).toHaveBeenCalledTimes(1);
  });

  it('does not sync on focus with no connection', async () => {
    mockNetwork.offline();

    await renderHook(() => useSyncLibraryOnFocus(preferences));

    expect(mockSyncLibrary).not.toHaveBeenCalled();
  });

  it('syncs when the connection comes back', async () => {
    mockNetwork.offline();
    await renderHook(() => useSyncLibraryOnFocus(preferences));
    expect(mockSyncLibrary).not.toHaveBeenCalled();

    await act(() => {
      mockNetwork.online();
    });

    expect(mockSyncLibrary).toHaveBeenCalledTimes(1);
  });

  it('does not sync on focus while the session is offline', async () => {
    mockSession = { ...mockSession, offline: true };

    await renderHook(() => useSyncLibraryOnFocus(preferences));

    expect(mockSyncLibrary).not.toHaveBeenCalled();
  });

  it('returns a trigger (pull-to-refresh) that syncs again', async () => {
    const { result } = await renderHook(() => useSyncLibraryOnFocus(preferences));
    expect(mockSyncLibrary).toHaveBeenCalledTimes(1);

    await act(() => {
      result.current();
    });

    expect(mockSyncLibrary).toHaveBeenCalledTimes(2);
  });

  it('lets pull-to-refresh try even when the connection looks down', async () => {
    mockNetwork.offline();
    const { result } = await renderHook(() => useSyncLibraryOnFocus(preferences));

    await act(() => {
      result.current();
    });

    expect(mockSyncLibrary).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no token', { token: null }],
    ['an undefined token', { token: undefined }],
    ['an empty token', { token: '' }],
    ['no creators yet', { creators: undefined }],
  ])('never syncs with %s', async (_name, session) => {
    mockSession = { ...mockSession, ...session };
    const { result } = await renderHook(() => useSyncLibraryOnFocus(preferences));

    await act(() => {
      result.current();
    });

    expect(mockSyncLibrary).not.toHaveBeenCalled();
  });
});

describe('useClearLibraryOnSignOut', () => {
  const query = createQueryWrapper();
  const seed = (): void => {
    query.client.setQueryData(['offline-library', 'post', 'p1'], { id: 'p1' });
    query.client.setQueryData(['offline-library', 'creators'], []);
    query.client.setQueryData(['other'], 'kept');
  };
  const cached = (): unknown[] =>
    query.client
      .getQueryCache()
      .getAll()
      .map((entry) => entry.queryKey[0]);
  const run = (initial: boolean) =>
    renderHook(
      ({ signedIn }: { signedIn: boolean }) => {
        useClearLibraryOnSignOut(signedIn);
      },
      { initialProps: { signedIn: initial }, wrapper: query.wrapper },
    );

  beforeEach(() => {
    query.client.clear();
    seed();
  });

  afterAll(() => {
    query.client.clear();
  });

  it('empties the cached library reads on sign-out, and only those', async () => {
    const { rerender } = await run(true);
    expect(cached()).toEqual(['offline-library', 'offline-library', 'other']);

    await rerender({ signedIn: false });

    expect(cached()).toEqual(['other']);
  });

  it('leaves the cached library reads while signed in or still loading', async () => {
    const { rerender } = await run(false);
    await rerender({ signedIn: true });
    await rerender({ signedIn: true });

    expect(cached()).toEqual(['offline-library', 'offline-library', 'other']);
  });

  it('deletes the library when a signed-in session ends', async () => {
    const { rerender } = await run(true);
    expect(mockClearLibrary).not.toHaveBeenCalled();

    await rerender({ signedIn: false });

    expect(mockClearLibrary).toHaveBeenCalledTimes(1);
  });

  it('keeps it while a launch is still loading the session, and when signing in', async () => {
    const { rerender } = await run(false);
    await rerender({ signedIn: false });
    expect(mockClearLibrary).not.toHaveBeenCalled();

    await rerender({ signedIn: true });
    expect(mockClearLibrary).not.toHaveBeenCalled();
  });

  it('keeps it while the session stays signed in', async () => {
    const { rerender } = await run(true);

    await rerender({ signedIn: true });

    expect(mockClearLibrary).not.toHaveBeenCalled();
  });

  it('deletes it on every sign-out', async () => {
    const { rerender } = await run(true);

    await rerender({ signedIn: false });
    await rerender({ signedIn: true });
    await rerender({ signedIn: false });

    expect(mockClearLibrary).toHaveBeenCalledTimes(2);
  });
});
