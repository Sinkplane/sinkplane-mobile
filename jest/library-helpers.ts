/**
 * Helpers for the offline library's unit tests (alias `@test/library-helpers`): a fresh library
 * database, list posts with the fields the library indexes, and a scripted `fetch`.
 */
import type { Video } from '@/shared';
import { deleteOfflineDb, offlineDb } from '@/utils/offline/offline-db';

import { mockSqlite } from './mocks/expo-sqlite';

const LIBRARY_DB_NAME = 'offline-library.db';

import { makeComments, makeVideo, makeVideoPost, techCreator, techMainChannel } from './fixtures';

/** A freshly migrated, empty library database (the previous test's one is dropped). */
export async function freshLibraryDb(): Promise<Awaited<ReturnType<typeof offlineDb>>> {
  await deleteOfflineDb();
  return offlineDb();
}

export interface LibraryVideoOptions {
  readonly title?: string;
  readonly releaseDate?: string | null;
  readonly text?: string;
  readonly tags?: readonly string[];
  readonly comments?: number;
  readonly duration?: number;
  readonly channel?: typeof techMainChannel;
  readonly creator?: typeof techCreator;
}

type MakeVideoOptions = NonNullable<Parameters<typeof makeVideo>[2]>;

function videoOptions(id: string, options: LibraryVideoOptions): MakeVideoOptions {
  const made: MakeVideoOptions = { id, title: options.title ?? `Title ${id}` };
  if (options.releaseDate !== undefined) {
    made.releaseDate = options.releaseDate;
  }
  if (options.duration !== undefined) {
    made.duration = options.duration;
  }
  return made;
}

const searchable = (options: LibraryVideoOptions): Pick<Video, 'text' | 'tags' | 'comments'> => ({
  text: options.text ?? '',
  tags: [...(options.tags ?? [])],
  comments: options.comments ?? 0,
});

/** A list post (`makeVideo`) with the searchable fields set. */
export function libraryVideo(id: string, options: LibraryVideoOptions = {}): Video {
  const base = makeVideo(
    options.creator ?? techCreator,
    options.channel ?? techMainChannel,
    videoOptions(id, options),
  );
  return { ...base, ...searchable(options) };
}

/** `2026-01-DD` at noon UTC. */
export const dayIso = (day: number): string => new Date(Date.UTC(2026, 0, day, 12)).toISOString();

export interface FakeResponse {
  readonly status?: number;
  readonly body?: unknown;
  readonly text?: string;
}

/** Answers one request: undefined means a 404. */
export type FetchRoute = (url: URL) => FakeResponse | undefined | Promise<FakeResponse | undefined>;

const hrefOf = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
};

/** Replaces `fetch` with `route`; returns the mock (its calls are the requests, in order). */
export function mockFetch(route: FetchRoute): jest.Mock {
  const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
    const answer = (await route(new URL(hrefOf(input)))) ?? { status: 404, text: 'not found' };
    const status = answer.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(answer.body),
      text: () => Promise.resolve(answer.text ?? JSON.stringify(answer.body)),
    };
  });
  globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  return fetchMock;
}

/** Replaces `fetch` with one that fails like a dropped connection (or with `reason`). */
export function mockFetchFailing(reason: unknown = new Error('offline')): void {
  globalThis.fetch = () =>
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- may be a non-Error
    Promise.reject(reason);
}

interface FetchCall {
  readonly href: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** The requests a fetch mock saw, in order. */
export function fetchedRequests(fetchMock: jest.Mock): FetchCall[] {
  const calls = fetchMock.mock.calls as [
    RequestInfo | URL,
    { headers?: Record<string, string> }?,
  ][];
  return calls.map(([input, init]) => ({ href: hrefOf(input), headers: init?.headers ?? {} }));
}

/** The URLs a fetch mock was called with, in order. */
export const fetchedUrls = (fetchMock: jest.Mock): URL[] =>
  fetchedRequests(fetchMock).map((call) => new URL(call.href));

/** Query results of the library database as plain rows (alias columns to camelCase in the SQL). */
function sqlRows(sql: string, ...params: string[]): Record<string, unknown>[] {
  return mockSqlite
    .raw(LIBRARY_DB_NAME)
    .prepare(sql)
    .all(...params) as Record<string, unknown>[];
}

/** The first row of a query (see `sqlRows`). */
const sqlRow = (sql: string, ...params: string[]): Record<string, unknown> | undefined =>
  sqlRows(sql, ...params)[0];

export interface PostRow {
  readonly creatorId: string;
  readonly channelId: string | null;
  readonly releaseDate: string | null;
  readonly detailJson: string | null;
  readonly detailsSynced: number;
  readonly commentsSynced: number;
}

/** A post's bookkeeping columns, by id. */
export const postRow = (id: string): PostRow | undefined =>
  sqlRow(
    `SELECT creator_id AS creatorId, channel_id AS channelId, release_date AS releaseDate,
            detail_json AS detailJson, details_synced AS detailsSynced,
            comments_synced AS commentsSynced
     FROM posts WHERE id = ?`,
    id,
  ) as PostRow | undefined;

export interface BackfillRow {
  readonly creatorId: string;
  readonly offset: number;
  readonly done: number;
}

/** A creator's first-download progress. */
export const backfillRow = (creatorId: string): BackfillRow | undefined =>
  sqlRow(
    `SELECT creator_id AS creatorId, backfill_offset AS "offset", backfill_done AS done
     FROM creator_sync WHERE creator_id = ?`,
    creatorId,
  ) as BackfillRow | undefined;

/** The indexed caption text of a post. */
export const captionsOf = (id: string): string | undefined =>
  sqlRow(
    'SELECT captions FROM post_search WHERE rowid = (SELECT rowid FROM posts WHERE id = ?)',
    id,
  )?.['captions'] as string | undefined;

const DAY_MS = 86_400_000;
const SERIES_NEWEST = Date.UTC(2026, 5, 30, 12);

/** The release date of the `index`th newest post of a series (0 is the newest, a day apart). */
export const releasedAt = (index: number): string =>
  new Date(SERIES_NEWEST - index * DAY_MS).toISOString();

/** `count` posts of `creator`, newest first: `p0` is the newest (ids are `<prefix><index>`). */
export function series(count: number, creator = techCreator, prefix = 'p'): Video[] {
  return Array.from({ length: count }, (_, index) =>
    libraryVideo(`${prefix}${String(index)}`, { releaseDate: releasedAt(index), creator }),
  );
}

/**
 * Serves `/api/v3/content/creator` from each creator's posts (newest first), `limit` posts from
 * `fetchAfter`. `onRequest` sees every list request (creator id and offset) before it is answered.
 */
export function serveCreators(
  postsByCreator: Readonly<Record<string, readonly Video[]>>,
  onRequest?: (creatorId: string, offset: number) => void,
): jest.Mock {
  return mockFetch((url) => {
    if (url.pathname !== '/api/v3/content/creator') {
      return undefined;
    }
    const creatorId = url.searchParams.get('id') ?? '';
    const offset = Number(url.searchParams.get('fetchAfter'));
    onRequest?.(creatorId, offset);
    const posts = postsByCreator[creatorId] ?? [];
    return { body: posts.slice(offset, offset + Number(url.searchParams.get('limit'))) };
  });
}

export interface LibraryServer {
  /** Posts per creator, newest first. */
  readonly posts: Readonly<Record<string, readonly Video[]>>;
  /** Post ids whose details answer 500. */
  readonly failingPosts?: ReadonlySet<string>;
  /** Every creator list request waits for this first. */
  readonly gate?: Promise<unknown>;
  /** Every list request answers 500. */
  readonly failList?: boolean;
}

function serveCreatorList(server: LibraryServer, url: URL): FakeResponse | Promise<FakeResponse> {
  return Promise.resolve(server.gate).then(() => {
    if (server.failList === true) {
      return { status: 500, text: 'list down' };
    }
    const offset = Number(url.searchParams.get('fetchAfter'));
    const posts = server.posts[url.searchParams.get('id') ?? ''] ?? [];
    return { body: posts.slice(offset, offset + Number(url.searchParams.get('limit'))) };
  });
}

function servePost(server: LibraryServer, id: string): FakeResponse {
  if (server.failingPosts?.has(id) === true) {
    return { status: 500, text: 'post down' };
  }
  return { body: { ...makeVideoPost(libraryVideo(id)), videoAttachments: [] } };
}

/**
 * A fake Floatplane for the library sync: creator lists, post details (no caption tracks) and
 * two comments per post.
 */
export function serveLibrary(server: LibraryServer): jest.Mock {
  const routes = new Map<string, (url: URL) => FakeResponse | Promise<FakeResponse>>([
    ['/api/v3/content/creator', (url) => serveCreatorList(server, url)],
    ['/api/v3/content/post', (url) => servePost(server, url.searchParams.get('id') ?? '')],
    [
      '/api/v3/comment',
      (url) => ({ body: makeComments(url.searchParams.get('blogPost') ?? '', 2) }),
    ],
  ]);
  return mockFetch((url) => routes.get(url.pathname)?.(url));
}

/** A promise and the function that resolves it. */
export function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Lets pending promise callbacks and timers run. */
export const flush = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Ids of the posts whose search entry matches the FTS5 expression `match`. */
export const postIdsMatching = (match: string): string[] =>
  sqlRows(
    'SELECT id FROM posts WHERE rowid IN (SELECT rowid FROM post_search WHERE post_search MATCH ?)',
    match,
  ).map((row) => String(Object.values(row)[0]));

/** Each post's sync flags: `d` is details synced, `c` comments synced. */
export const syncFlags = (): { id: string; d: number; c: number }[] =>
  sqlRows(
    'SELECT id, details_synced AS d, comments_synced AS c FROM posts ORDER BY id',
  ) as unknown as { id: string; d: number; c: number }[];
