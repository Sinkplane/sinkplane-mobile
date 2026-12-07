import type { SQLiteDatabase } from 'expo-sqlite';

import type { VideoPost } from '@/shared';
import type { PostComment } from '@/utils/post-comments-api';

import { writeTransaction } from './offline-db';

/** A post as the library holds it for the video page: its details and its saved comments. */
export interface LibraryPost {
  readonly post: VideoPost;
  readonly comments: readonly PostComment[];
}

/**
 * Saves a post's details (the video page's copy). With its caption text, the post's details sync is
 * done; without (the video page refreshing reactions), the details sync still fetches the captions.
 */
export async function savePostDetail(
  db: SQLiteDatabase,
  post: VideoPost,
  captions?: string,
): Promise<void> {
  await writeTransaction(db, async () => {
    await db.runAsync(
      'UPDATE posts SET detail_json = ? WHERE id = ?',
      JSON.stringify(post),
      post.id,
    );
    if (captions !== undefined) {
      await db.runAsync('UPDATE posts SET details_synced = 1 WHERE id = ?', post.id);
      await db.runAsync(
        'UPDATE post_search SET captions = ? WHERE rowid = (SELECT rowid FROM posts WHERE id = ?)',
        captions,
        post.id,
      );
    }
  });
}

/** Deletes every saved comment (comments are no longer kept); they'd sync again if kept later. */
export async function deleteAllComments(db: SQLiteDatabase): Promise<void> {
  await writeTransaction(db, async () => {
    await db.runAsync('DELETE FROM comments');
    await db.runAsync('UPDATE posts SET comments_synced = 0');
  });
}

/** Replaces a post's saved comments with `comments` (in display order). */
export async function saveComments(
  db: SQLiteDatabase,
  postId: string,
  comments: readonly PostComment[],
): Promise<void> {
  await writeTransaction(db, async () => {
    await db.runAsync('DELETE FROM comments WHERE post_id = ?', postId);
    for (const [position, comment] of comments.entries()) {
      await db.runAsync(
        'INSERT OR REPLACE INTO comments (id, post_id, position, json) VALUES (?, ?, ?, ?)',
        comment.id,
        postId,
        position,
        JSON.stringify(comment),
      );
    }
    await db.runAsync('UPDATE posts SET comments_synced = 1 WHERE id = ?', postId);
  });
}

interface PostRow {
  readonly json: string;
  readonly detail: string | null;
}

/**
 * The saved post for the video page: its details, else its list entry (the fields the page shows
 * are the same; attachments are ids only, so a video can't play from it), and its comments.
 */
export async function readLibraryPost(
  db: SQLiteDatabase,
  postId: string,
): Promise<LibraryPost | undefined> {
  const row = await db.getFirstAsync<PostRow>(
    'SELECT json, detail_json AS detail FROM posts WHERE id = ?',
    postId,
  );
  if (row === null) {
    return undefined;
  }
  const comments = await db.getAllAsync<{ json: string }>(
    'SELECT json FROM comments WHERE post_id = ? ORDER BY position',
    postId,
  );
  return {
    post: JSON.parse(row.detail ?? row.json) as VideoPost,
    comments: comments.map((comment) => JSON.parse(comment.json) as PostComment),
  };
}

/** Ids of up to `limit` posts still missing details (or comments, when `withComments`), newest first. */
export async function pendingPosts(
  db: SQLiteDatabase,
  withComments: boolean,
  limit: number,
): Promise<string[]> {
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM posts
     WHERE details_synced = 0 OR (? = 1 AND comments_synced = 0)
     ORDER BY release_date DESC LIMIT ?`,
    withComments ? 1 : 0,
    limit,
  );
  return rows.map((row) => row.id);
}

/** How many posts still need syncing (progress for the list's status line). */
export async function countPending(db: SQLiteDatabase, withComments: boolean): Promise<number> {
  const row = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM posts
     WHERE details_synced = 0 OR (? = 1 AND comments_synced = 0)`,
    withComments ? 1 : 0,
  );
  return row?.total ?? 0;
}
