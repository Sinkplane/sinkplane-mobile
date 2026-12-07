import { techCreator } from '@test/fixtures';
import { deferred, flush, serveLibrary, series } from '@test/library-helpers';

import {
  clearLibrary,
  getLibrarySyncStatus,
  stopLibrarySync,
  syncLibrary,
  type LibrarySyncJob,
} from './library-sync-runner';
import { offlineDb } from './offline-db';
import { savePosts } from './offline-posts';

const job: LibrarySyncJob = {
  token: 'tok',
  preferences: { level: 'metadata', since: null },
  creators: [techCreator],
};

let errorSpy: jest.SpyInstance;

beforeEach(async () => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await clearLibrary();
  errorSpy.mockClear();
});

afterEach(() => {
  errorSpy.mockRestore();
});

/** Runs `onPostRequest` when the sync asks for a post's details, before the answer comes. */
function onPostRequest(fetchMock: jest.Mock, onRequest: () => void): void {
  const base = fetchMock.getMockImplementation() as (...args: unknown[]) => unknown;
  fetchMock.mockImplementation((input: unknown, ...rest: unknown[]) => {
    if (String(input).includes('/api/v3/content/post')) {
      onRequest();
    }
    return base(input, ...rest);
  });
}

const postRequests = (fetchMock: jest.Mock): number =>
  fetchMock.mock.calls.filter(([input]) => String(input).includes('/api/v3/content/post')).length;

describe('syncLibrary: stopped during the lists', () => {
  it('returns without bumping the version or counting the pending posts', async () => {
    // Pending posts the sync would count if it went on.
    await savePosts(await offlineDb(), series(2));
    const gate = deferred();
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(2) }, gate: gate.promise });
    const before = getLibrarySyncStatus();
    const run = syncLibrary(job);
    await flush();

    const stopped = stopLibrarySync();
    gate.release();
    await stopped;
    await run;

    expect(getLibrarySyncStatus()).toEqual({ ...before, running: false });
    expect(getLibrarySyncStatus().pending).toBe(0);
    expect(postRequests(fetchMock)).toBe(0);
  });
});

describe('syncLibrary: stopped during the details', () => {
  it('skips the pending updates and the second version bump', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(3) } });
    onPostRequest(fetchMock, () => void stopLibrarySync());
    const start = getLibrarySyncStatus().version;

    await syncLibrary(job);

    // The lists bumped once; the first post finished but nothing counted after the stop.
    expect(getLibrarySyncStatus()).toEqual({
      running: false,
      pending: 3,
      error: undefined,
      version: start + 1,
    });
    expect(postRequests(fetchMock)).toBe(1);
  });
});

describe('syncLibrary: counting the pending posts fails', () => {
  it('logs the failure instead of failing the sync', async () => {
    const fetchMock = serveLibrary({ posts: { [techCreator.id]: series(2) } });
    const db = await offlineDb();
    const failure = new Error('count failed');
    const original = db.getFirstAsync.bind(db) as unknown as (
      source: string,
      ...params: unknown[]
    ) => Promise<unknown>;
    const failCounts = (source: string, ...params: unknown[]): Promise<unknown> =>
      source.includes('COUNT(*)') ? Promise.reject(failure) : original(source, ...params);
    onPostRequest(fetchMock, () => {
      jest.spyOn(db, 'getFirstAsync').mockImplementation(failCounts);
    });

    await expect(syncLibrary(job)).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith('[Offline] Could not count the pending posts', failure);
    expect(getLibrarySyncStatus().error).toBeUndefined();
    expect(getLibrarySyncStatus().running).toBe(false);
  });
});
