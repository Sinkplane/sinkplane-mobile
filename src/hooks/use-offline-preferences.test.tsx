import { renderHook, waitFor } from '@testing-library/react-native';

import { useApplyLibraryChoice, useOfflinePreferences } from '@/hooks/use-offline-preferences';
import { techCreator } from '@test/fixtures';
import { createQueryWrapper } from '@test/query-wrapper';
import { items } from '@test/mocks/expo-secure-store';
import { mockSqlite } from '@test/mocks/expo-sqlite';
import { act } from 'react';

import { clearLibrary } from '@/utils/offline/library-sync-runner';

const ignore = (): void => undefined;
const KEY = 'sinkplane.offline.preferences';

let errorSpy: jest.SpyInstance;
const clients: { clear: () => void }[] = [];

beforeEach(async () => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await clearLibrary();
});

afterEach(() => {
  clients.forEach((client) => {
    client.clear();
  });
  clients.length = 0;
  errorSpy.mockRestore();
});

function setup() {
  const query = createQueryWrapper();
  clients.push(query.client);
  return query;
}

describe('useOfflinePreferences', () => {
  it('is undefined while it reads, then null before the wizard was completed', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => useOfflinePreferences(), { wrapper });

    expect(result.current).toBeUndefined();
    await waitFor(() => {
      expect(result.current).toBeNull();
    });
  });

  it('reads the saved choice', async () => {
    items.set(KEY, JSON.stringify({ level: 'comments', since: null }));
    const { wrapper } = setup();
    const { result } = await renderHook(() => useOfflinePreferences(), { wrapper });

    await waitFor(() => {
      expect(result.current).toEqual({ level: 'comments', since: null });
    });
  });
});

describe('useApplyLibraryChoice', () => {
  const none = {
    token: 'tok',
    preferences: { level: 'none', since: null },
    creators: [techCreator],
    counts: [],
  } as const;

  it('saves the choice and shows it to everyone reading the preferences', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(
      () => ({ prefs: useOfflinePreferences(), apply: useApplyLibraryChoice() }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.prefs).toBeNull();
    });

    await act(async () => {
      await result.current.apply.mutateAsync(none);
    });

    expect(JSON.parse(items.get(KEY) ?? '')).toEqual({ level: 'none', since: null });
    await waitFor(() => {
      expect(result.current.prefs).toEqual({ level: 'none', since: null });
    });
  });

  it('keeps the preferences unchanged when applying fails', async () => {
    mockSqlite.failOpen = new Error('no storage');
    const { wrapper } = setup();
    const { result } = await renderHook(
      () => ({ prefs: useOfflinePreferences(), apply: useApplyLibraryChoice() }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.prefs).toBeNull();
    });

    const failing = { ...none, preferences: { level: 'metadata', since: null } } as const;
    await act(async () => {
      await result.current.apply.mutateAsync(failing).catch(ignore);
    });

    await waitFor(() => {
      expect(result.current.apply.error?.message).toBe('no storage');
    });
    expect(result.current.prefs).toBeNull();
    expect(items.has(KEY)).toBe(false);
  });
});
