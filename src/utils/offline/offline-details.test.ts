import type { SQLiteDatabase } from 'expo-sqlite';

import {
  captionsOf,
  dayIso,
  freshLibraryDb,
  libraryVideo,
  postIdsMatching,
  postRow,
} from '@test/library-helpers';
import { makeComments, makeVideoPost } from '@test/fixtures';

import {
  countPending,
  deleteAllComments,
  pendingPosts,
  readLibraryPost,
  saveComments,
  savePostDetail,
} from './offline-details';
import { savePosts } from './offline-posts';

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await freshLibraryDb();
});

const listVideo = (id: string, day: number) => libraryVideo(id, { releaseDate: dayIso(day) });
const detailOf = (id: string, title = `Detail ${id}`) => makeVideoPost(listVideo(id, 1), { title });

describe('savePostDetail', () => {
  beforeEach(async () => {
    await savePosts(db, [listVideo('p1', 1), listVideo('p2', 2)]);
  });

  it('saves the details and the caption text, and marks the details synced', async () => {
    const post = detailOf('p1');
    await savePostDetail(db, post, 'the walrus speaks');

    expect(postRow('p1')).toMatchObject({
      detailJson: JSON.stringify(post),
      detailsSynced: 1,
      commentsSynced: 0,
    });
    expect(captionsOf('p1')).toBe('the walrus speaks');
    expect(postIdsMatching('walrus')).toEqual(['p1']);
  });

  it('marks the details synced even when the post has no captions (empty text)', async () => {
    await savePostDetail(db, detailOf('p1'), '');

    expect(postRow('p1')).toMatchObject({ detailsSynced: 1 });
    expect(captionsOf('p1')).toBe('');
  });

  it('without caption text, saves the details but does not mark them synced', async () => {
    const post = detailOf('p1');
    await savePostDetail(db, post);

    expect(postRow('p1')).toMatchObject({
      detailJson: JSON.stringify(post),
      detailsSynced: 0,
      commentsSynced: 0,
    });
  });

  it('without caption text, keeps the captions already indexed', async () => {
    await savePostDetail(db, detailOf('p1'), 'kept words');
    await savePostDetail(db, detailOf('p1', 'Refreshed'));

    expect(captionsOf('p1')).toBe('kept words');
    expect(postRow('p1')).toMatchObject({ detailsSynced: 1 });
    expect(JSON.parse(postRow('p1')?.detailJson ?? '')).toMatchObject({
      title: 'Refreshed',
    });
  });

  it('only touches the given post', async () => {
    await savePostDetail(db, detailOf('p1'), 'words');

    expect(postRow('p2')).toMatchObject({ detailJson: null, detailsSynced: 0, commentsSynced: 0 });
    expect(captionsOf('p2')).toBe('');
  });

  it('ignores a post the library does not hold', async () => {
    await savePostDetail(db, detailOf('ghost'), 'words');

    expect(postRow('ghost')).toBeUndefined();
    expect(postIdsMatching('words')).toEqual([]);
  });
});

describe('saveComments', () => {
  beforeEach(async () => {
    await savePosts(db, [listVideo('p1', 1), listVideo('p2', 2)]);
  });

  it('saves the comments in display order and marks them synced', async () => {
    const comments = makeComments('p1', 3);
    await saveComments(db, 'p1', comments);

    expect(postRow('p1')).toMatchObject({ commentsSynced: 1 });
    expect((await readLibraryPost(db, 'p1'))?.comments).toEqual(comments);
  });

  it('replaces the comments it held', async () => {
    await saveComments(db, 'p1', makeComments('p1', 3));
    const fresh = makeComments('p1', 3).reverse().slice(0, 2);

    await saveComments(db, 'p1', fresh);

    expect((await readLibraryPost(db, 'p1'))?.comments).toEqual(fresh);
  });

  it('keeps another post comments', async () => {
    await saveComments(db, 'p2', makeComments('p2', 2));
    await saveComments(db, 'p1', makeComments('p1', 1));

    expect((await readLibraryPost(db, 'p2'))?.comments).toHaveLength(2);
  });

  it('marks a post with no comments as synced, and clears old ones', async () => {
    await saveComments(db, 'p1', makeComments('p1', 2));
    await saveComments(db, 'p1', []);

    expect((await readLibraryPost(db, 'p1'))?.comments).toEqual([]);
    expect(postRow('p1')).toMatchObject({ commentsSynced: 1 });
  });

  it('does not mark details synced', async () => {
    await saveComments(db, 'p1', makeComments('p1', 1));

    expect(postRow('p1')).toMatchObject({ detailsSynced: 0 });
  });
});

describe('deleteAllComments', () => {
  beforeEach(async () => {
    await savePosts(db, [listVideo('p1', 1), listVideo('p2', 2)]);
    await saveComments(db, 'p1', makeComments('p1', 2));
    await saveComments(db, 'p2', makeComments('p2', 3));
  });

  it('deletes every post comments', async () => {
    await deleteAllComments(db);

    expect((await readLibraryPost(db, 'p1'))?.comments).toEqual([]);
    expect((await readLibraryPost(db, 'p2'))?.comments).toEqual([]);
  });

  it('marks every post comments as not synced, so they sync again if kept later', async () => {
    await deleteAllComments(db);

    expect(postRow('p1')).toMatchObject({ commentsSynced: 0 });
    expect(postRow('p2')).toMatchObject({ commentsSynced: 0 });
    expect(await countPending(db, true)).toBe(2);
  });

  it('leaves the posts and their details alone', async () => {
    await savePostDetail(db, detailOf('p1'), 'spoken words');

    await deleteAllComments(db);

    expect(postRow('p1')).toMatchObject({ detailsSynced: 1 });
    expect((await readLibraryPost(db, 'p1'))?.post.title).toBe('Detail p1');
  });

  it('does nothing in an empty library', async () => {
    await deleteAllComments(await freshLibraryDb());

    expect(await countPending(await freshLibraryDb(), true)).toBe(0);
  });
});

describe('readLibraryPost', () => {
  it('is undefined for a post the library does not hold', async () => {
    expect(await readLibraryPost(db, 'nope')).toBeUndefined();
  });

  it('falls back to the list entry before the details are synced', async () => {
    const video = listVideo('p1', 1);
    await savePosts(db, [video]);

    expect(await readLibraryPost(db, 'p1')).toEqual({ post: video, comments: [] });
  });

  it('prefers the details once they are saved', async () => {
    await savePosts(db, [listVideo('p1', 1)]);
    const post = detailOf('p1', 'From the details');
    await savePostDetail(db, post);

    const saved = await readLibraryPost(db, 'p1');

    expect(saved?.post).toEqual(post);
    expect(saved?.post.title).toBe('From the details');
  });

  it('returns the comments in saved order', async () => {
    await savePosts(db, [listVideo('p1', 1)]);
    const comments = makeComments('p1', 12);
    await saveComments(db, 'p1', comments);

    expect((await readLibraryPost(db, 'p1'))?.comments.map((comment) => comment.id)).toEqual(
      comments.map((comment) => comment.id),
    );
  });
});

describe('pendingPosts and countPending', () => {
  beforeEach(async () => {
    await savePosts(db, [
      listVideo('old', 1),
      listVideo('mid', 2),
      listVideo('new', 3),
      listVideo('newest', 4),
    ]);
  });

  it('lists posts missing details, newest first', async () => {
    expect(await pendingPosts(db, false, 10)).toEqual(['newest', 'new', 'mid', 'old']);
    expect(await countPending(db, false)).toBe(4);
  });

  it('stops at the limit', async () => {
    expect(await pendingPosts(db, false, 2)).toEqual(['newest', 'new']);
    expect(await pendingPosts(db, false, 4)).toHaveLength(4);
    expect(await pendingPosts(db, false, 0)).toEqual([]);
  });

  it('drops posts whose details are synced', async () => {
    await savePostDetail(db, detailOf('newest'), '');
    await savePostDetail(db, detailOf('mid'), '');

    expect(await pendingPosts(db, false, 10)).toEqual(['new', 'old']);
    expect(await countPending(db, false)).toBe(2);
  });

  it('ignores missing comments unless they are kept', async () => {
    for (const id of ['newest', 'new', 'mid', 'old']) {
      await savePostDetail(db, detailOf(id), '');
    }

    expect(await pendingPosts(db, false, 10)).toEqual([]);
    expect(await countPending(db, false)).toBe(0);
  });

  it('with comments kept, also lists posts whose details are done but comments are not', async () => {
    for (const id of ['newest', 'new', 'mid', 'old']) {
      await savePostDetail(db, detailOf(id), '');
    }
    await saveComments(db, 'new', makeComments('new', 1));

    expect(await pendingPosts(db, true, 10)).toEqual(['newest', 'mid', 'old']);
    expect(await countPending(db, true)).toBe(3);
  });

  it('with comments kept, a post with comments but no details is still pending', async () => {
    for (const id of ['newest', 'new', 'mid', 'old']) {
      await saveComments(db, id, makeComments(id, 1));
    }
    await savePostDetail(db, detailOf('mid'), '');

    expect(await pendingPosts(db, true, 10)).toEqual(['newest', 'new', 'old']);
    expect(await countPending(db, true)).toBe(3);
  });

  it('is empty once everything is synced', async () => {
    for (const id of ['newest', 'new', 'mid', 'old']) {
      await savePostDetail(db, detailOf(id), '');
      await saveComments(db, id, []);
    }

    expect(await pendingPosts(db, true, 10)).toEqual([]);
    expect(await countPending(db, true)).toBe(0);
  });

  it('counts nothing in an empty library', async () => {
    await db.runAsync('DELETE FROM posts');

    expect(await countPending(db, true)).toBe(0);
  });
});
