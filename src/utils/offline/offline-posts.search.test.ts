import type { SQLiteDatabase } from 'expo-sqlite';

import { AssDass } from '@/shared';
import { dayIso, freshLibraryDb, libraryVideo } from '@test/library-helpers';
import { makeCreator, techCreator, techMainChannel } from '@test/fixtures';

import { listPosts, savePosts } from './offline-posts';

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await freshLibraryDb();
});

const searchIds = async (search: string): Promise<string[]> =>
  (
    await listPosts(db, {
      creatorIds: [techCreator.id],
      sort: AssDass.DESC,
      limit: 50,
      offset: 0,
      search,
    })
  ).map((video) => video.id);

describe('listPosts search', () => {
  const zebra = { ...techMainChannel, title: 'Zebra Lounge' };
  const okapi = makeCreator({ id: techCreator.id, title: 'Okapi Labs' }, [zebra]);

  beforeEach(async () => {
    await savePosts(db, [
      libraryVideo('p1', {
        title: 'Quantum Computing Explained',
        text: '<p>We <b>dissect</b> the <a href="https://x.test">qubit</a> &amp; friends</p>',
        tags: ['physics', 'hardware-news'],
        releaseDate: dayIso(3),
        channel: zebra,
        creator: okapi,
      }),
      libraryVideo('p2', { title: 'Café Crawl', text: '', releaseDate: dayIso(2) }),
      libraryVideo('p3', { title: 'Plain Post', releaseDate: dayIso(1) }),
    ]);
  });

  it('matches titles', async () => {
    expect(await searchIds('quantum')).toEqual(['p1']);
  });

  it('matches the description as text, without markup', async () => {
    expect(await searchIds('dissect')).toEqual(['p1']);
    expect(await searchIds('qubit')).toEqual(['p1']);
    expect(await searchIds('friends')).toEqual(['p1']);
    expect(await searchIds('href')).toEqual([]);
    expect(await searchIds('strong')).toEqual([]);
  });

  it('matches tags', async () => {
    expect(await searchIds('physics')).toEqual(['p1']);
    expect(await searchIds('hardware')).toEqual(['p1']);
  });

  it('matches the channel and creator names', async () => {
    expect(await searchIds('zebra')).toEqual(['p1']);
    expect(await searchIds('okapi')).toEqual(['p1']);
  });

  it('matches caption text once it is synced', async () => {
    expect(await searchIds('walrus')).toEqual([]);
    await db.runAsync(
      "UPDATE post_search SET captions = 'the walrus said hello' WHERE rowid = (SELECT rowid FROM posts WHERE id = 'p3')",
    );

    expect(await searchIds('walrus')).toEqual(['p3']);
  });

  it('matches word prefixes, as the user types', async () => {
    expect(await searchIds('quan')).toEqual(['p1']);
    expect(await searchIds('q')).toEqual(['p1']);
    expect(await searchIds('uantum')).toEqual([]);
  });

  it('requires every word, in any order and any column', async () => {
    expect(await searchIds('quantum okapi')).toEqual(['p1']);
    expect(await searchIds('okapi quantum')).toEqual(['p1']);
    expect(await searchIds('quantum walrus')).toEqual([]);
  });

  it('ignores case and diacritics', async () => {
    expect(await searchIds('QUANTUM')).toEqual(['p1']);
    expect(await searchIds('cafe')).toEqual(['p2']);
    expect(await searchIds('café')).toEqual(['p2']);
  });

  it('lists everything for blank input', async () => {
    expect(await searchIds('')).toHaveLength(3);
    expect(await searchIds('   ')).toHaveLength(3);
  });

  it('treats FTS operators as plain words', async () => {
    expect(await searchIds('quantum OR plain')).toEqual([]);
    expect(await searchIds('quantum NOT plain')).toEqual([]);
    expect(await searchIds('NEAR')).toEqual([]);
    expect(await searchIds('title:quantum')).toEqual([]);
    expect(await searchIds('quant*')).toEqual(['p1']);
  });

  it('matches an operator word when a post really contains it', async () => {
    await savePosts(db, [libraryVideo('p4', { title: 'This OR That', releaseDate: dayIso(4) })]);

    expect(await searchIds('or')).toEqual(['p4']);
    expect(await searchIds('this or that')).toEqual(['p4']);
  });

  it('survives quotes and punctuation in the input', async () => {
    await savePosts(db, [libraryVideo('p5', { title: 'He said "hello"', releaseDate: dayIso(5) })]);

    expect(await searchIds('"hello"')).toEqual(['p5']);
    expect(await searchIds('"')).toEqual([]);
    for (const input of ['(', ')', '-', '^', '"unterminated', "it's", 'a AND', '*']) {
      expect(Array.isArray(await searchIds(input))).toBe(true);
    }
  });
});
