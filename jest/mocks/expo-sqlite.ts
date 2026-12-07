/**
 * `expo-sqlite` on Node's built-in SQLite (`node:sqlite`, with FTS5 like the app's native build):
 * the app's real SQL runs in tests. Registered with `jest.mock` in the suites' setup files (the
 * Jest configs map no module for it). Databases are in memory, by name, until `mockSqlite.reset()`
 * (per test) or `deleteDatabaseAsync`. `mockSqlite.failOpen` makes opening fail (storage errors).
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type BindValue = string | number | null | boolean | undefined;
type BindParams = readonly BindValue[] | Record<string, BindValue>;

const toInput = (value: BindValue): SQLInputValue => {
  if (value === undefined) {
    return null;
  }
  return typeof value === 'boolean' ? Number(value) : value;
};

/** expo-sqlite takes params variadically or as one array. */
function bindings(params: readonly unknown[]): SQLInputValue[] {
  const [first] = params;
  const list = params.length === 1 && Array.isArray(first) ? (first as BindValue[]) : params;
  return (list as readonly BindValue[]).map(toInput);
}

export class MockSQLiteDatabase {
  private closed = false;

  constructor(
    readonly databaseName: string,
    private readonly db: DatabaseSync,
  ) {}

  private live(): DatabaseSync {
    if (this.closed) {
      throw new Error(`Database ${this.databaseName} is closed`);
    }
    return this.db;
  }

  execAsync(source: string): Promise<void> {
    this.live().exec(source);
    return Promise.resolve();
  }

  runAsync(
    source: string,
    ...params: unknown[]
  ): Promise<{ lastInsertRowId: number; changes: number }> {
    const result = this.live()
      .prepare(source)
      .run(...bindings(params));
    return Promise.resolve({
      lastInsertRowId: Number(result.lastInsertRowid),
      changes: Number(result.changes),
    });
  }

  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const row = this.live()
      .prepare(source)
      .get(...bindings(params));
    return Promise.resolve((row as T | undefined) ?? null);
  }

  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    return Promise.resolve(
      this.live()
        .prepare(source)
        .all(...bindings(params)) as T[],
    );
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.live().exec('BEGIN');
    try {
      await task();
      this.live().exec('COMMIT');
    } catch (error) {
      this.live().exec('ROLLBACK');
      throw error;
    }
  }

  closeAsync(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

const databases = new Map<string, DatabaseSync>();

export const mockSqlite = {
  /** When set, `openDatabaseAsync` rejects with it. */
  failOpen: undefined as Error | undefined,
  /** The raw database behind `name` (to seed or inspect rows), opened if needed. */
  raw(name: string): DatabaseSync {
    let db = databases.get(name);
    if (db === undefined) {
      db = new DatabaseSync(':memory:');
      databases.set(name, db);
    }
    return db;
  },
  exists(name: string): boolean {
    return databases.has(name);
  },
  reset(): void {
    for (const db of databases.values()) {
      db.close();
    }
    databases.clear();
    mockSqlite.failOpen = undefined;
  },
};

export function openDatabaseAsync(databaseName: string): Promise<MockSQLiteDatabase> {
  if (mockSqlite.failOpen !== undefined) {
    return Promise.reject(mockSqlite.failOpen);
  }
  return Promise.resolve(new MockSQLiteDatabase(databaseName, mockSqlite.raw(databaseName)));
}

export function deleteDatabaseAsync(databaseName: string): Promise<void> {
  databases.get(databaseName)?.close();
  databases.delete(databaseName);
  return Promise.resolve();
}

export type SQLiteDatabase = MockSQLiteDatabase;
export type { BindParams };
