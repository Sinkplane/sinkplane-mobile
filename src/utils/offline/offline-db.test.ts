import * as sqlite from 'expo-sqlite';

import { mockSqlite } from '@test/mocks/expo-sqlite';

import { deleteOfflineDb, offlineDb, writeTransaction } from './offline-db';

const DB_NAME = 'offline-library.db';

let errorSpy: jest.SpyInstance;

beforeEach(async () => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await deleteOfflineDb();
  errorSpy.mockClear();
});

afterEach(() => {
  errorSpy.mockRestore();
});

const tableNames = (): string[] =>
  (
    mockSqlite
      .raw(DB_NAME)
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name")
      .all() as { name: string }[]
  ).map((row) => row.name);

describe('offlineDb', () => {
  it('opens the library and migrates the schema', async () => {
    await offlineDb();

    expect(tableNames()).toEqual(
      expect.arrayContaining(['posts', 'comments', 'creators', 'creator_sync', 'post_search']),
    );
  });

  it('opens once: every caller gets the same connection', async () => {
    const open = jest.spyOn(sqlite, 'openDatabaseAsync');
    const [first, second] = await Promise.all([offlineDb(), offlineDb()]);
    const third = await offlineDb();

    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(DB_NAME);
    open.mockRestore();
  });

  it('forgets a failed open, so the next call tries again', async () => {
    mockSqlite.failOpen = new Error('disk full');
    await expect(offlineDb()).rejects.toThrow('disk full');

    mockSqlite.failOpen = undefined;
    const db = await offlineDb();
    expect(await db.getFirstAsync('SELECT COUNT(*) AS total FROM posts')).toEqual({ total: 0 });
  });
});

describe('writeTransaction', () => {
  it('runs writes one after the other, each in its own transaction', async () => {
    const db = await offlineDb();
    const events: string[] = [];
    const slow = (name: string, ms: number) => async (): Promise<void> => {
      events.push(`${name}:start`);
      await new Promise((resolve) => setTimeout(resolve, ms));
      await db.runAsync('INSERT INTO creators (id, position, json) VALUES (?, 0, ?)', name, '{}');
      events.push(`${name}:end`);
    };

    await Promise.all([
      writeTransaction(db, slow('a', 20)),
      writeTransaction(db, slow('b', 1)),
      writeTransaction(db, slow('c', 1)),
    ]);

    expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end', 'c:start', 'c:end']);
    const rows = await db.getAllAsync<{ id: string }>('SELECT id FROM creators ORDER BY id');
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('rejects a failed write (rolled back) and still runs the ones queued behind it', async () => {
    const db = await offlineDb();

    const failed = writeTransaction(db, async () => {
      await db.runAsync('INSERT INTO creators (id, position, json) VALUES (?, 0, ?)', 'x', '{}');
      throw new Error('write failed');
    });
    const after = writeTransaction(db, async () => {
      await db.runAsync('INSERT INTO creators (id, position, json) VALUES (?, 1, ?)', 'y', '{}');
    });

    await expect(failed).rejects.toThrow('write failed');
    await expect(after).resolves.toBeUndefined();
    const rows = await db.getAllAsync<{ id: string }>('SELECT id FROM creators');
    expect(rows.map((row) => row.id)).toEqual(['y']);
  });

  it('keeps working after a failure with nothing queued', async () => {
    const db = await offlineDb();
    await expect(writeTransaction(db, () => Promise.reject(new Error('first')))).rejects.toThrow(
      'first',
    );

    await expect(writeTransaction(db, () => Promise.resolve())).resolves.toBeUndefined();
  });
});

describe('deleteOfflineDb', () => {
  it('closes and deletes the open library', async () => {
    const db = await offlineDb();

    await deleteOfflineDb();

    expect(mockSqlite.exists(DB_NAME)).toBe(false);
    expect(() => db.getAllAsync('SELECT 1')).toThrow('closed');
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('opens a fresh, empty library afterwards', async () => {
    const before = await offlineDb();
    await before.runAsync('INSERT INTO creators (id, position, json) VALUES (?, 0, ?)', 'x', '{}');

    await deleteOfflineDb();
    const after = await offlineDb();

    expect(after).not.toBe(before);
    expect(await after.getAllAsync('SELECT id FROM creators')).toEqual([]);
  });

  it('deletes the file even when the library was never opened this run', async () => {
    const remove = jest.spyOn(sqlite, 'deleteDatabaseAsync');

    await deleteOfflineDb();

    expect(remove).toHaveBeenCalledWith(DB_NAME);
    expect(errorSpy).not.toHaveBeenCalled();
    remove.mockRestore();
  });

  it('logs instead of throwing when the library cannot be closed', async () => {
    const db = await offlineDb();
    const failure = new Error('close failed');
    jest.spyOn(db, 'closeAsync').mockRejectedValueOnce(failure);

    await expect(deleteOfflineDb()).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      '[Offline] Could not delete the offline library',
      failure,
    );
  });

  it('logs instead of throwing when the file cannot be deleted', async () => {
    const failure = new Error('busy');
    const remove = jest.spyOn(sqlite, 'deleteDatabaseAsync').mockRejectedValueOnce(failure);

    await expect(deleteOfflineDb()).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      '[Offline] Could not delete the offline library',
      failure,
    );
    remove.mockRestore();
  });

  it('makes an open that starts during the deletion wait for it, then yields an empty library', async () => {
    const before = await offlineDb();
    await before.runAsync('INSERT INTO creators (id, position, json) VALUES (?, 0, ?)', 'x', '{}');
    const realDelete = sqlite.deleteDatabaseAsync;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const remove = jest
      .spyOn(sqlite, 'deleteDatabaseAsync')
      .mockImplementationOnce(async (name) => {
        await gate;
        await realDelete(name);
      });
    const open = jest.spyOn(sqlite, 'openDatabaseAsync');
    const events: string[] = [];

    const deletion = deleteOfflineDb().then(() => events.push('deleted'));
    const reopened = offlineDb().then((db) => {
      events.push('opened');
      return db;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(events).toEqual([]);
    expect(open).not.toHaveBeenCalled();

    release();
    const after = await reopened;
    await deletion;

    expect(events).toEqual(['deleted', 'opened']);
    expect(open).toHaveBeenCalledTimes(1);
    expect(after).not.toBe(before);
    expect(await after.getAllAsync('SELECT id FROM creators')).toEqual([]);
    remove.mockRestore();
    open.mockRestore();
  });

  it('still lets the library open after a deletion failed', async () => {
    const remove = jest
      .spyOn(sqlite, 'deleteDatabaseAsync')
      .mockRejectedValueOnce(new Error('busy'));

    await deleteOfflineDb();
    const db = await offlineDb();

    expect(await db.getFirstAsync('SELECT COUNT(*) AS total FROM posts')).toEqual({ total: 0 });
    remove.mockRestore();
  });
});
