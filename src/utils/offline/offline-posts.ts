import type { SQLiteDatabase } from 'expo-sqlite';

import { AssDass, type Creator, type Video } from '@/shared';
import { htmlToText } from '@/utils/format-video';

import { writeTransaction } from './offline-db';
import { searchMatch } from './search-query';

/** The searchable fields of a list post (captions are added once its details are synced). */
function searchRow(video: Video): readonly string[] {
  return [
    video.title,
    htmlToText(video.text),
    video.tags.join(' '),
    [video.channel.title, video.creator.title].join(' '),
  ];
}

async function upsertPost(db: SQLiteDatabase, video: Video): Promise<number> {
  const row = await db.getFirstAsync<{ rowid: number }>(
    `INSERT INTO posts (id, creator_id, channel_id, release_date, json) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET json = excluded.json, release_date = excluded.release_date,
       channel_id = excluded.channel_id
     RETURNING rowid`,
    video.id,
    video.creator.id,
    video.channel.id,
    video.releaseDate,
    JSON.stringify(video),
  );
  return row?.rowid ?? 0;
}

/** Re-indexes a post, keeping the caption text its details sync found. */
async function indexPost(db: SQLiteDatabase, rowid: number, video: Video): Promise<void> {
  const indexed = await db.getFirstAsync<{ captions: string }>(
    'SELECT captions FROM post_search WHERE rowid = ?',
    rowid,
  );
  await db.runAsync('DELETE FROM post_search WHERE rowid = ?', rowid);
  await db.runAsync(
    'INSERT INTO post_search (rowid, title, body, tags, names, captions) VALUES (?, ?, ?, ?, ?, ?)',
    rowid,
    ...searchRow(video),
    indexed?.captions ?? '',
  );
}

/** Saves (or updates) list posts, keeping any details, comments and captions already synced. */
export async function savePosts(db: SQLiteDatabase, videos: readonly Video[]): Promise<void> {
  await writeTransaction(db, async () => {
    for (const video of videos) {
      await indexPost(db, await upsertPost(db, video), video);
    }
  });
}

/** Which of `ids` are already in the library. */
export async function knownPostIds(
  db: SQLiteDatabase,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set();
  }
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM posts WHERE id IN (${ids.map(() => '?').join(',')})`,
    ...ids,
  );
  return new Set(rows.map((row) => row.id));
}

export interface LibraryQuery {
  readonly creatorIds: readonly string[];
  readonly channel?: string | undefined;
  /** Free text matched against titles, descriptions, tags, channel/creator names and captions. */
  readonly search?: string | undefined;
  readonly sort: AssDass;
  readonly limit: number;
  readonly offset: number;
}

function whereClause(query: LibraryQuery): { sql: string; params: string[] } {
  const clauses = [`creator_id IN (${query.creatorIds.map(() => '?').join(',')})`];
  const params = [...query.creatorIds];
  if (query.channel !== undefined) {
    clauses.push('channel_id = ?');
    params.push(query.channel);
  }
  const match = searchMatch(query.search);
  if (match !== undefined) {
    clauses.push('rowid IN (SELECT rowid FROM post_search WHERE post_search MATCH ?)');
    params.push(match);
  }
  return { sql: clauses.join(' AND '), params };
}

const parseVideo = (row: { json: string }): Video => JSON.parse(row.json) as Video;

/** One page of the library, newest (or oldest) first. */
export async function listPosts(db: SQLiteDatabase, query: LibraryQuery): Promise<Video[]> {
  if (query.creatorIds.length === 0) {
    return [];
  }
  const { sql, params } = whereClause(query);
  const direction = query.sort === AssDass.ASC ? 'ASC' : 'DESC';
  const rows = await db.getAllAsync<{ json: string }>(
    `SELECT json FROM posts WHERE ${sql} ORDER BY release_date ${direction}, id ${direction}
     LIMIT ? OFFSET ?`,
    ...params,
    query.limit,
    query.offset,
  );
  return rows.map(parseVideo);
}

/** Removes posts released before `since` (the kept range got shorter), with their comments. */
export async function deletePostsBefore(db: SQLiteDatabase, since: string): Promise<void> {
  const old = 'FROM posts WHERE release_date IS NULL OR release_date < ?';
  await writeTransaction(db, async () => {
    await db.runAsync(`DELETE FROM comments WHERE post_id IN (SELECT id ${old})`, since);
    await db.runAsync(`DELETE FROM post_search WHERE rowid IN (SELECT rowid ${old})`, since);
    await db.runAsync('DELETE FROM posts WHERE release_date IS NULL OR release_date < ?', since);
  });
}

/** Remembers the subscribed creators, so the list (and its creator picker) works offline. */
export async function saveCreators(
  db: SQLiteDatabase,
  creators: readonly Creator[],
): Promise<void> {
  await writeTransaction(db, async () => {
    await db.runAsync('DELETE FROM creators');
    for (const [position, creator] of creators.entries()) {
      await db.runAsync(
        'INSERT INTO creators (id, position, json) VALUES (?, ?, ?)',
        creator.id,
        position,
        JSON.stringify(creator),
      );
    }
  });
}

export async function readCreators(db: SQLiteDatabase): Promise<Creator[]> {
  const rows = await db.getAllAsync<{ json: string }>(
    'SELECT json FROM creators ORDER BY position',
  );
  return rows.map((row) => JSON.parse(row.json) as Creator);
}

/** How many posts the library holds. */
export async function countPosts(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM posts');
  return row?.total ?? 0;
}
