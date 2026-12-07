import * as SecureStore from 'expo-secure-store';

import { items } from '@test/mocks/expo-secure-store';

import {
  inRange,
  keepsLibrary,
  readOfflinePreferences,
  writeOfflinePreferences,
} from './offline-preferences';

const KEY = 'sinkplane.offline.preferences';

let errorSpy: jest.SpyInstance;

beforeEach(() => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  errorSpy.mockRestore();
});

describe('readOfflinePreferences', () => {
  it('is null before the wizard has been completed', async () => {
    expect(await readOfflinePreferences()).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('reads a saved choice', async () => {
    items.set(KEY, JSON.stringify({ level: 'comments', since: '2026-01-01T00:00:00.000Z' }));

    expect(await readOfflinePreferences()).toEqual({
      level: 'comments',
      since: '2026-01-01T00:00:00.000Z',
    });
  });

  it('reads every level, and a null start date (everything)', async () => {
    for (const level of ['none', 'metadata', 'comments'] as const) {
      items.set(KEY, JSON.stringify({ level, since: null }));
      expect(await readOfflinePreferences()).toEqual({ level, since: null });
    }
  });

  it('drops extra fields', async () => {
    items.set(KEY, JSON.stringify({ level: 'metadata', since: null, extra: 1 }));

    expect(await readOfflinePreferences()).toStrictEqual({ level: 'metadata', since: null });
  });

  it.each([
    ['damaged JSON', '{not json'],
    ['a non-object', '"metadata"'],
    ['null', 'null'],
    ['no level', JSON.stringify({ since: null })],
    ['an unknown level', JSON.stringify({ level: 'everything', since: null })],
    ['a non-string level', JSON.stringify({ level: 1, since: null })],
    ['no since', JSON.stringify({ level: 'metadata' })],
    ['an unparsable since', JSON.stringify({ level: 'metadata', since: 'last tuesday' })],
    ['a non-string since', JSON.stringify({ level: 'metadata', since: 20260101 })],
  ])('treats %s as not completed', async (_name, raw) => {
    items.set(KEY, raw);

    expect(await readOfflinePreferences()).toBeNull();
  });

  it('logs damaged JSON, but not a merely invalid choice', async () => {
    items.set(KEY, '{not json');
    await readOfflinePreferences();
    expect(errorSpy).toHaveBeenCalledWith(
      '[Offline] Could not read the offline preferences',
      expect.any(SyntaxError),
    );

    errorSpy.mockClear();
    items.set(KEY, JSON.stringify({ level: 'nope', since: null }));
    await readOfflinePreferences();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('is null (and logs) when the secure store throws', async () => {
    const failure = new Error('keychain locked');
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(failure);

    expect(await readOfflinePreferences()).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(
      '[Offline] Could not read the offline preferences',
      failure,
    );
  });
});

describe('writeOfflinePreferences', () => {
  it('saves the choice, and reads it back', async () => {
    await writeOfflinePreferences({ level: 'metadata', since: '2025-06-01T00:00:00.000Z' });

    expect(JSON.parse(items.get(KEY) ?? '')).toEqual({
      level: 'metadata',
      since: '2025-06-01T00:00:00.000Z',
    });
    expect(await readOfflinePreferences()).toEqual({
      level: 'metadata',
      since: '2025-06-01T00:00:00.000Z',
    });
  });

  it('rejects when the secure store fails', async () => {
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('full'));

    await expect(writeOfflinePreferences({ level: 'none', since: null })).rejects.toThrow('full');
  });
});

describe('keepsLibrary', () => {
  it('is false until a choice is made, and for none', () => {
    expect(keepsLibrary(undefined)).toBe(false);
    expect(keepsLibrary(null)).toBe(false);
    expect(keepsLibrary({ level: 'none', since: null })).toBe(false);
  });

  it('is true for metadata and comments', () => {
    expect(keepsLibrary({ level: 'metadata', since: null })).toBe(true);
    expect(keepsLibrary({ level: 'comments', since: '2026-01-01T00:00:00.000Z' })).toBe(true);
  });
});

describe('inRange', () => {
  const since = '2026-01-10T00:00:00.000Z';

  it('keeps everything without a start date, even posts with no release date', () => {
    expect(inRange(null, null)).toBe(true);
    expect(inRange('1999-01-01T00:00:00.000Z', null)).toBe(true);
  });

  it('keeps posts released at or after the start date', () => {
    expect(inRange(since, since)).toBe(true);
    expect(inRange('2026-01-10T00:00:00.001Z', since)).toBe(true);
    expect(inRange('2027-01-01T00:00:00.000Z', since)).toBe(true);
  });

  it('drops posts released before it', () => {
    expect(inRange('2026-01-09T23:59:59.999Z', since)).toBe(false);
  });

  it('drops posts with no release date when there is a start date', () => {
    expect(inRange(null, since)).toBe(false);
  });
});
