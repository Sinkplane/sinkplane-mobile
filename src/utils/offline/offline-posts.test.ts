import type { SQLiteDatabase } from 'expo-sqlite';

import { AssDass } from '@/shared';
import { dayIso, freshLibraryDb, libraryVideo, postRow } from '@test/library-helpers';
import { gamingCreator, gamingMainChannel, techCreator, techSideChannel } from '@test/fixtures';

import {
  countPosts,
  deletePostsBefore,
  knownPostIds,
  listPosts,
  readCreators,
  saveCreators,
  savePosts,
  type LibraryQuery,
} from './offline-posts';

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await freshLibraryDb();
});

const query = (overrides: Partial<LibraryQuery> = {}): LibraryQuery => ({
  creatorIds: [techCreator.id],
  sort: AssDass.DESC,
  limit: 50,
  offset: 0,
  ...overrides,
});

const idsOf = async (overrides: Partial<LibraryQuery> = {}): Promise<string[]> =>
  (await listPosts(db, query(overrides))).map((video) => video.id);

const searchIds = (search: string): Promise<string[]> => idsOf({ search });

const searchRows = async (): Promise<number> =>
  (await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM post_search'))?.total ??
  0;

describe('savePosts and listPosts', () => {
  it('round-trips the posts it saves', async () => {
    const video = libraryVideo('p1', { releaseDate: dayIso(5) });
    await savePosts(db, [video]);

    expect(await listPosts(db, query())).toEqual([video]);
  });

  it('stores the columns the list queries on', async () => {
    await savePosts(db, [libraryVideo('p1', { releaseDate: dayIso(5), channel: techSideChannel })]);

    expect(postRow('p1')).toMatchObject({
      creatorId: techCreator.id,
      channelId: techSideChannel.id,
      releaseDate: dayIso(5),
      detailJson: null,
      detailsSynced: 0,
      commentsSynced: 0,
    });
  });

  it('saves nothing for an empty list', async () => {
    await savePosts(db, []);

    expect(await countPosts(db)).toBe(0);
  });

  it('updates a post it already holds, without duplicating it or its search row', async () => {
    await savePosts(db, [libraryVideo('p1', { title: 'Old title', releaseDate: dayIso(5) })]);
    await savePosts(db, [
      libraryVideo('p1', { title: 'New title', releaseDate: dayIso(6), channel: techSideChannel }),
    ]);

    const [only, ...rest] = await listPosts(db, query());
    expect(rest).toEqual([]);
    expect(only?.title).toBe('New title');
    expect(postRow('p1')).toMatchObject({ releaseDate: dayIso(6), channelId: techSideChannel.id });
    expect(await searchRows()).toBe(1);
    expect(await searchIds('new')).toEqual(['p1']);
    expect(await searchIds('old')).toEqual([]);
  });

  it('keeps the details, comments and caption text already synced', async () => {
    await savePosts(db, [libraryVideo('p1', { title: 'First', releaseDate: dayIso(5) })]);
    await db.runAsync(
      "UPDATE posts SET detail_json = '{}', details_synced = 1, comments_synced = 1",
    );
    await db.runAsync(
      "UPDATE post_search SET captions = 'spoken walrus' WHERE rowid = (SELECT rowid FROM posts)",
    );
    await db.runAsync(
      "INSERT INTO comments (id, post_id, position, json) VALUES ('c1', 'p1', 0, '{}')",
    );

    await savePosts(db, [libraryVideo('p1', { title: 'Second', releaseDate: dayIso(5) })]);

    expect(postRow('p1')).toMatchObject({ detailJson: '{}', detailsSynced: 1, commentsSynced: 1 });
    expect(await db.getAllAsync('SELECT id FROM comments')).toHaveLength(1);
    expect(await searchIds('walrus')).toEqual(['p1']);
    expect(await searchIds('second')).toEqual(['p1']);
  });

  it('rolls the whole batch back when one post cannot be saved', async () => {
    const broken = { ...libraryVideo('p2'), tags: undefined } as unknown as ReturnType<
      typeof libraryVideo
    >;

    await expect(savePosts(db, [libraryVideo('p1'), broken])).rejects.toThrow();

    expect(await countPosts(db)).toBe(0);
    expect(await searchRows()).toBe(0);
  });
});

describe('listPosts filters', () => {
  beforeEach(async () => {
    await savePosts(db, [
      libraryVideo('tech-main', { releaseDate: dayIso(3) }),
      libraryVideo('tech-side', { releaseDate: dayIso(2), channel: techSideChannel }),
      libraryVideo('game', {
        releaseDate: dayIso(1),
        creator: gamingCreator,
        channel: gamingMainChannel,
      }),
    ]);
  });

  it('lists only the given creators', async () => {
    expect(await idsOf({ creatorIds: [techCreator.id] })).toEqual(['tech-main', 'tech-side']);
    expect(await idsOf({ creatorIds: [gamingCreator.id] })).toEqual(['game']);
    expect(await idsOf({ creatorIds: [techCreator.id, gamingCreator.id] })).toEqual([
      'tech-main',
      'tech-side',
      'game',
    ]);
  });

  it('lists nothing without creators', async () => {
    expect(await idsOf({ creatorIds: [] })).toEqual([]);
  });

  it('filters by channel', async () => {
    expect(await idsOf({ channel: techSideChannel.id })).toEqual(['tech-side']);
    expect(await idsOf({ channel: 'unknown' })).toEqual([]);
  });

  it('does not filter by channel when none is chosen', async () => {
    expect(await idsOf({ channel: undefined })).toHaveLength(2);
  });

  it('combines the channel and the search', async () => {
    expect(await idsOf({ channel: techSideChannel.id, search: 'side' })).toEqual(['tech-side']);
    expect(await idsOf({ channel: techSideChannel.id, search: 'main' })).toEqual([]);
  });

  it('keeps searching inside the chosen creators', async () => {
    expect(await idsOf({ search: 'game' })).toEqual([]);
    expect(await idsOf({ creatorIds: [gamingCreator.id], search: 'game' })).toEqual(['game']);
  });
});

describe('listPosts order and paging', () => {
  beforeEach(async () => {
    await savePosts(db, [
      libraryVideo('b', { releaseDate: dayIso(2) }),
      libraryVideo('a', { releaseDate: dayIso(1) }),
      libraryVideo('d', { releaseDate: dayIso(3) }),
      libraryVideo('c', { releaseDate: dayIso(3) }),
    ]);
  });

  it('lists newest first, breaking ties by id', async () => {
    expect(await idsOf({ sort: AssDass.DESC })).toEqual(['d', 'c', 'b', 'a']);
  });

  it('lists oldest first, breaking ties by id', async () => {
    expect(await idsOf({ sort: AssDass.ASC })).toEqual(['a', 'b', 'c', 'd']);
  });

  it('pages with limit and offset', async () => {
    expect(await idsOf({ limit: 2, offset: 0 })).toEqual(['d', 'c']);
    expect(await idsOf({ limit: 2, offset: 2 })).toEqual(['b', 'a']);
    expect(await idsOf({ limit: 3, offset: 3 })).toEqual(['a']);
    expect(await idsOf({ limit: 2, offset: 4 })).toEqual([]);
  });

  it('pages through search results too', async () => {
    expect(await idsOf({ search: 'title', limit: 3, offset: 1 })).toEqual(['c', 'b', 'a']);
  });
});

describe('deletePostsBefore', () => {
  beforeEach(async () => {
    await savePosts(db, [
      libraryVideo('old', { title: 'Ancient', releaseDate: dayIso(1) }),
      libraryVideo('edge', { title: 'Boundary', releaseDate: dayIso(5) }),
      libraryVideo('new', { title: 'Fresh', releaseDate: dayIso(9) }),
      libraryVideo('undated', { title: 'Timeless', releaseDate: null }),
    ]);
    for (const id of ['old', 'edge', 'undated']) {
      await db.runAsync(
        "INSERT INTO comments (id, post_id, position, json) VALUES (?, ?, 0, '{}')",
        `c-${id}`,
        id,
      );
    }
  });

  it('removes posts released before the date, and those without a release date', async () => {
    await deletePostsBefore(db, dayIso(5));

    expect(await idsOf()).toEqual(['new', 'edge']);
    expect(await countPosts(db)).toBe(2);
  });

  it('removes their comments and search entries, keeping the others', async () => {
    await deletePostsBefore(db, dayIso(5));

    const comments = await db.getAllAsync<{ id: string }>('SELECT id FROM comments');
    expect(comments.map((comment) => comment.id)).toEqual(['c-edge']);
    expect(await searchRows()).toBe(2);
    expect(await searchIds('ancient')).toEqual([]);
    expect(await searchIds('timeless')).toEqual([]);
    expect(await searchIds('boundary')).toEqual(['edge']);
  });

  it('keeps every dated post when the date is older than all of them', async () => {
    await deletePostsBefore(db, dayIso(1));

    expect(await idsOf()).toEqual(['new', 'edge', 'old']);
  });
});

describe('creators', () => {
  it('reads nothing before any are saved', async () => {
    expect(await readCreators(db)).toEqual([]);
  });

  it('reads the saved creators in the order they were saved', async () => {
    await saveCreators(db, [gamingCreator, techCreator]);

    expect(await readCreators(db)).toEqual([gamingCreator, techCreator]);
  });

  it('replaces the previous list', async () => {
    await saveCreators(db, [techCreator, gamingCreator]);
    await saveCreators(db, [techCreator]);

    expect(await readCreators(db)).toEqual([techCreator]);
  });

  it('can save an empty list', async () => {
    await saveCreators(db, [techCreator]);
    await saveCreators(db, []);

    expect(await readCreators(db)).toEqual([]);
  });
});

describe('countPosts', () => {
  it('counts the posts in the library', async () => {
    expect(await countPosts(db)).toBe(0);
    await savePosts(db, [libraryVideo('a'), libraryVideo('b')]);
    expect(await countPosts(db)).toBe(2);
  });
});

describe('knownPostIds', () => {
  it('is empty for no ids', async () => {
    await savePosts(db, [libraryVideo('a')]);

    expect(await knownPostIds(db, [])).toEqual(new Set());
  });

  it('returns which of the ids the library holds', async () => {
    await savePosts(db, [libraryVideo('a'), libraryVideo('b')]);

    expect(await knownPostIds(db, ['a', 'zzz', 'b'])).toEqual(new Set(['a', 'b']));
    expect(await knownPostIds(db, ['zzz'])).toEqual(new Set());
  });
});
