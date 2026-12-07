import * as SecureStore from 'expo-secure-store';

import { logError } from '@/utils/log';

/**
 * What the offline library keeps, chosen in the first-run wizard (and again from Settings):
 * - `none`: nothing; the app works online only (plus downloaded videos).
 * - `metadata`: the video list with each post's details and caption text (searchable offline).
 * - `comments`: all of that, plus every post's comments and their reactions.
 */
export type OfflineLevel = 'none' | 'metadata' | 'comments';

export interface OfflinePreferences {
  readonly level: OfflineLevel;
  /** ISO date of the oldest post to keep; null keeps each creator's entire collection. */
  readonly since: string | null;
}

const OFFLINE_PREFERENCES_KEY = 'sinkplane.offline.preferences';

const LEVELS: readonly OfflineLevel[] = ['none', 'metadata', 'comments'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isLevel = (value: unknown): value is OfflineLevel => LEVELS.some((level) => level === value);

const isSince = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));

function parsePreferences(raw: string): OfflinePreferences | null {
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || !isLevel(value['level']) || !isSince(value['since'])) {
    return null;
  }
  return { level: value['level'], since: value['since'] };
}

/** The saved choice, or null when the wizard hasn't been completed (or the entry is damaged). */
export async function readOfflinePreferences(): Promise<OfflinePreferences | null> {
  try {
    const raw = await SecureStore.getItemAsync(OFFLINE_PREFERENCES_KEY);
    return raw === null ? null : parsePreferences(raw);
  } catch (error) {
    logError('[Offline] Could not read the offline preferences', error);
    return null;
  }
}

export async function writeOfflinePreferences(preferences: OfflinePreferences): Promise<void> {
  await SecureStore.setItemAsync(OFFLINE_PREFERENCES_KEY, JSON.stringify(preferences));
}

/** Whether the library is kept at all. */
export const keepsLibrary = (
  preferences: OfflinePreferences | null | undefined,
): preferences is OfflinePreferences =>
  preferences !== null && preferences !== undefined && preferences.level !== 'none';

/** Whether posts released at `releaseDate` fall inside the kept range. */
export function inRange(releaseDate: string | null, since: string | null): boolean {
  if (since === null) {
    return true;
  }
  return releaseDate !== null && releaseDate >= since;
}
