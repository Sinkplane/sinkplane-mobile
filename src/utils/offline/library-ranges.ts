import type { OfflineLevel, OfflinePreferences } from './offline-preferences';

/** How far back the library goes: a preset age, or each creator's entire collection. */
export type LibraryRange = '1m' | '6m' | '1y' | '3y' | 'all';

export interface RangeOption {
  readonly range: LibraryRange;
  readonly label: string;
  /** Months back from today; undefined for everything. */
  readonly months: number | undefined;
}

export const RANGE_OPTIONS: readonly RangeOption[] = [
  { range: '1m', label: 'Last month', months: 1 },
  { range: '6m', label: '6 months', months: 6 },
  { range: '1y', label: '1 year', months: 12 },
  { range: '3y', label: '3 years', months: 36 },
  { range: 'all', label: 'Everything', months: undefined },
];

const DEFAULT_RANGE: LibraryRange = '6m';

const monthsOf = (range: LibraryRange): number | undefined =>
  RANGE_OPTIONS.find((option) => option.range === range)?.months;

/** The start date (ISO, at midnight UTC) of `range` counted back from `now`; null for everything. */
export function sinceFor(range: LibraryRange, now: number): string | null {
  const months = monthsOf(range);
  if (months === undefined) {
    return null;
  }
  const today = new Date(now);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() - months;
  // The same day of the month, or the month's last day when it's shorter (31 Mar → 28/29 Feb).
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(today.getUTCDate(), lastDay))).toISOString();
}

/** The preset closest to a saved start date (Settings reopens the wizard on it). */
function rangeOf(since: string | null, now: number): LibraryRange {
  if (since === null) {
    return 'all';
  }
  const age = now - Date.parse(since);
  const distance = (range: LibraryRange): number =>
    Math.abs(now - Date.parse(sinceFor(range, now) ?? '') - age);
  return RANGE_OPTIONS.filter((option) => option.months !== undefined).reduce<LibraryRange>(
    (best, option) => (distance(option.range) < distance(best) ? option.range : best),
    DEFAULT_RANGE,
  );
}

/**
 * The level and range a wizard starts on: the saved choice, else the defaults. Without offline
 * support there's no range to keep, so the range starts on the default.
 */
export function initialChoice(
  saved: OfflinePreferences | null | undefined,
  now: number,
): { level: OfflineLevel; range: LibraryRange } {
  if (saved === null || saved === undefined) {
    return { level: 'metadata', range: DEFAULT_RANGE };
  }
  const range = saved.level === 'none' ? DEFAULT_RANGE : rangeOf(saved.since, now);
  return { level: saved.level, range };
}
