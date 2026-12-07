import { initialChoice, RANGE_OPTIONS, sinceFor, type LibraryRange } from './library-ranges';

const NOW = Date.UTC(2026, 9, 28, 15, 30, 45, 123);
const DAY_MS = 86_400_000;

describe('sinceFor', () => {
  it.each([
    ['1m', '2026-09-28T00:00:00.000Z'],
    ['6m', '2026-04-28T00:00:00.000Z'],
    ['1y', '2025-10-28T00:00:00.000Z'],
    ['3y', '2023-10-28T00:00:00.000Z'],
  ] as const)('%s starts at midnight UTC that many months back', (range, expected) => {
    expect(sinceFor(range, NOW)).toBe(expected);
  });

  it('keeps everything for "all"', () => {
    expect(sinceFor('all', NOW)).toBeNull();
  });

  it('ends on the last day of a shorter month instead of overflowing past it', () => {
    expect(sinceFor('1m', Date.UTC(2026, 2, 31, 12))).toBe('2026-02-28T00:00:00.000Z');
    expect(sinceFor('1m', Date.UTC(2028, 2, 31, 12))).toBe('2028-02-29T00:00:00.000Z');
    expect(sinceFor('6m', Date.UTC(2026, 7, 31, 12))).toBe('2026-02-28T00:00:00.000Z');
    expect(sinceFor('1m', Date.UTC(2026, 4, 31, 12))).toBe('2026-04-30T00:00:00.000Z');
  });

  it('keeps the day when the earlier month is long enough', () => {
    expect(sinceFor('1m', Date.UTC(2026, 1, 28, 12))).toBe('2026-01-28T00:00:00.000Z');
    expect(sinceFor('1m', Date.UTC(2026, 6, 31, 12))).toBe('2026-06-30T00:00:00.000Z');
  });

  it('crosses year boundaries', () => {
    expect(sinceFor('1m', Date.UTC(2026, 0, 15, 9))).toBe('2025-12-15T00:00:00.000Z');
    expect(sinceFor('6m', Date.UTC(2026, 2, 1, 23, 59))).toBe('2025-09-01T00:00:00.000Z');
  });
});

describe('RANGE_OPTIONS', () => {
  it('offers the presets, then everything', () => {
    expect(RANGE_OPTIONS.map((option) => [option.range, option.label, option.months])).toEqual([
      ['1m', 'Last month', 1],
      ['6m', '6 months', 6],
      ['1y', '1 year', 12],
      ['3y', '3 years', 36],
      ['all', 'Everything', undefined],
    ]);
  });
});

describe('initialChoice', () => {
  it('defaults to details and six months before anything is saved', () => {
    expect(initialChoice(null, NOW)).toEqual({ level: 'metadata', range: '6m' });
    expect(initialChoice(undefined, NOW)).toEqual({ level: 'metadata', range: '6m' });
  });

  it('reopens on the saved level', () => {
    expect(initialChoice({ level: 'comments', since: null }, NOW).level).toBe('comments');
    expect(initialChoice({ level: 'none', since: null }, NOW).level).toBe('none');
    expect(initialChoice({ level: 'metadata', since: null }, NOW).level).toBe('metadata');
  });

  it('starts on the default range after none (nothing saved a start date)', () => {
    expect(initialChoice({ level: 'none', since: null }, NOW)).toEqual({
      level: 'none',
      range: '6m',
    });
  });

  it('ignores the start date after none too', () => {
    expect(initialChoice({ level: 'none', since: sinceFor('3y', NOW) }, NOW).range).toBe('6m');
  });

  it('maps no start date to everything', () => {
    expect(initialChoice({ level: 'metadata', since: null }, NOW).range).toBe('all');
  });

  it.each(['1m', '6m', '1y', '3y'] as const)('maps the start date of %s back to it', (range) => {
    const since = sinceFor(range, NOW);

    expect(initialChoice({ level: 'metadata', since }, NOW).range).toBe(range);
  });

  const rangeAgo = (days: number): LibraryRange =>
    initialChoice({ level: 'metadata', since: new Date(NOW - days * DAY_MS).toISOString() }, NOW)
      .range;

  it('picks the closest preset for any other date', () => {
    expect(rangeAgo(0)).toBe('1m');
    expect(rangeAgo(14)).toBe('1m');
    expect(rangeAgo(60)).toBe('1m');
    expect(rangeAgo(150)).toBe('6m');
    expect(rangeAgo(200)).toBe('6m');
    expect(rangeAgo(300)).toBe('1y');
    expect(rangeAgo(500)).toBe('1y');
    expect(rangeAgo(900)).toBe('3y');
    expect(rangeAgo(4000)).toBe('3y');
  });

  it('never picks everything for a dated choice', () => {
    expect(rangeAgo(100_000)).toBe('3y');
  });
});
