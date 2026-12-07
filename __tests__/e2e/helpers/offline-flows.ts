/**
 * Shared steps of the offline support E2E suites (offline-*.e2e.test.tsx): old posts to count,
 * the wizard's controls, and the library database.
 */
import { FIXED_NOW, makeVideo, techCreator, techMainChannel } from '@test/fixtures';
import type { OfflinePreferences } from '@/utils/offline/offline-preferences';

import type { Runtime } from './runtime';

const DAY_MS = 24 * 60 * 60 * 1000;
export const LIBRARY_DB = 'offline-library.db';
export const PREFERENCES_KEY = 'sinkplane.offline.preferences';

/** Posts in the default world: 13 per channel, three channels. */
export const RECENT_POSTS = 39;

/** Old Tech Main posts, so each range holds a different number of posts (1 month: 39 … all: 43). */
export const OLD_POSTS = [
  { id: 'old-3-months', daysAgo: 90 },
  { id: 'old-8-months', daysAgo: 240 },
  { id: 'old-2-years', daysAgo: 730 },
  { id: 'old-5-years', daysAgo: 1800 },
] as const;

/** Posts each range holds once `addOldPosts` ran. */
export const RANGE_POSTS = { '1m': 39, '6m': 40, '1y': 41, '3y': 42, all: 43 } as const;

/** Appends OLD_POSTS (oldest last, as the API lists them) to Tech's main channel. */
export function addOldPosts(rt: Runtime): void {
  const old = OLD_POSTS.map(({ id, daysAgo }) =>
    makeVideo(techCreator, techMainChannel, {
      id,
      title: `Archive ${id}`,
      releaseDate: new Date(FIXED_NOW.getTime() - daysAgo * DAY_MS).toISOString(),
    }),
  );
  rt.api.setChannelVideos(techCreator.id, techMainChannel.id, [
    ...rt.api.channelVideos(techMainChannel.id),
    ...old,
  ]);
}

/** Launch signed in, with the first-run wizard showing (or `preferences` already chosen). */
export async function launch(rt: Runtime, preferences?: OfflinePreferences | null): Promise<void> {
  const { mockNotifications } = rt.notifications;
  mockNotifications.promptAnswer = 'denied';
  if (preferences !== undefined) {
    rt.seedOfflinePreferences(preferences);
  }
  rt.seedSession();
  await rt.renderApp();
}

interface TextNode {
  readonly children?: readonly (TextNode | string)[];
}

/** The text an element shows (its Text descendants' strings, joined). */
export function textContent(node: TextNode | string): string {
  if (typeof node === 'string') {
    return node;
  }
  return (node.children ?? []).map(textContent).join('');
}

export const estimateText = (rt: Runtime): string =>
  textContent(rt.screen.getByTestId('offline-estimate'));

/** The saved offline support choice, as the secure store holds it. */
export function savedPreferences(rt: Runtime): OfflinePreferences | undefined {
  const raw = rt.secureStore.get(PREFERENCES_KEY);
  return raw === undefined ? undefined : (JSON.parse(raw) as OfflinePreferences);
}

/** Rows of the library database. */
export function libraryRows(rt: Runtime, table: 'posts' | 'comments' | 'creators'): number {
  if (!rt.sqlite.exists(LIBRARY_DB)) {
    return 0;
  }
  const row = rt.sqlite.raw(LIBRARY_DB).prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
    n: number;
  };
  return row.n;
}

/** Waits until every saved post has its details (and comments, at the comments level). */
export async function untilLibrarySynced(rt: Runtime, withComments: boolean): Promise<void> {
  await rt.until(
    () => {
      const row = rt.sqlite
        .raw(LIBRARY_DB)
        .prepare(
          `SELECT COUNT(*) AS n FROM posts WHERE details_synced = 0 ${
            withComments ? 'OR comments_synced = 0' : ''
          }`,
        )
        .get() as { n: number };
      expect(row.n).toBe(0);
      expect(libraryRows(rt, 'posts')).toBeGreaterThan(0);
    },
    { maxFakeMs: 120_000, stepMs: 200 },
  );
}

type Row = Record<string, string | number | null>;

/** What the library database holds, to put back on the "device" after a relaunch. */
export interface LibrarySnapshot {
  readonly ddl: readonly string[];
  readonly tables: readonly { name: string; rows: readonly Row[] }[];
}

const DATA_TABLES = ['posts', 'comments', 'creators', 'creator_sync'] as const;

export function snapshotLibrary(rt: Runtime): LibrarySnapshot {
  const db = rt.sqlite.raw(LIBRARY_DB);
  const ddl = (
    db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'post_search_%'",
      )
      .all() as { sql: string }[]
  ).map((entry) => entry.sql);
  const tables = DATA_TABLES.map((name) => ({
    name,
    rows: db.prepare(`SELECT * FROM ${name}`).all() as Row[],
  }));
  const search = db
    .prepare('SELECT rowid AS rowid, title, body, tags, names, captions FROM post_search')
    .all() as Row[];
  return { ddl, tables: [...tables, { name: 'post_search', rows: search }] };
}

export function restoreLibrary(rt: Runtime, snapshot: LibrarySnapshot): void {
  const db = rt.sqlite.raw(LIBRARY_DB);
  snapshot.ddl.forEach((sql) => {
    db.exec(sql);
  });
  for (const { name, rows } of snapshot.tables) {
    for (const row of rows) {
      const columns = Object.keys(row);
      db.prepare(
        `INSERT INTO ${name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      ).run(...Object.values(row));
    }
  }
}

export const ALL_POSTS = { level: 'metadata', since: null } as const;
export const ALL_POSTS_WITH_COMMENTS = { level: 'comments', since: null } as const;

/** Ids of the posts the Videos tab lists. */
export const listIds = (rt: Runtime): string[] => rt.listItemIds('videos-list');

/** Waits until the Videos tab lists `count` posts. */
export async function untilListed(rt: Runtime, count: number): Promise<void> {
  await rt.until(
    () => {
      expect(listIds(rt)).toHaveLength(count);
    },
    { maxFakeMs: 60_000, stepMs: 100 },
  );
}

/** Launched on the library list, synced: every post saved with its details (and comments). */
export async function openSyncedLibrary(
  rt: Runtime,
  preferences: OfflinePreferences = ALL_POSTS,
): Promise<void> {
  await launch(rt, preferences);
  await untilLibrarySynced(rt, preferences.level === 'comments');
  await untilListed(rt, 20);
}

/** Leaves the Videos tab for Settings and comes back (its list gains focus again). */
export async function leaveAndReturn(rt: Runtime): Promise<void> {
  await rt.selectTab('settings');
  await rt.until(() => {
    expect(rt.selectedTab()).toBe('settings');
  });
  await rt.selectTab('index');
  await rt.until(() => {
    expect(rt.selectedTab()).toBe('index');
  });
}

/** The connection is gone (the API and the OS say so); waits for the offline banner. */
export async function goOffline(rt: Runtime): Promise<void> {
  const { api } = rt;
  api.offline = true;
  await rt.act(() => {
    rt.network.offline();
  });
  await rt.until(() => {
    expect(rt.screen.getByTestId('offline-banner')).toBeTruthy();
  });
}

/** Strings in alphabetical order (a comparable list of ids). */
export const alphabetical = (ids: readonly string[]): string[] =>
  [...ids].sort((a, b) => a.localeCompare(b));
