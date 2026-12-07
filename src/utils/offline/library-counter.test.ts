import { releasedAt, serveCreators, series, mockFetchFailing } from '@test/library-helpers';

import { LibraryCounter, type CounterSnapshot } from './library-counter';

const A = 'creator-a';
const B = 'creator-b';

/** Resolves once the counter has finished (or failed) a count. */
const settled = (counter: LibraryCounter): Promise<CounterSnapshot> =>
  new Promise((resolve) => {
    const stop = counter.subscribe(() => {
      const snapshot = counter.getSnapshot();
      if (snapshot.status === 'done' || snapshot.status === 'error') {
        stop();
        resolve(snapshot);
      }
    });
  });

/** An action that runs after the current call has returned. */
const later = (action: () => void) => (): void => {
  queueMicrotask(action);
};

const idle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const sizes = (snapshot: CounterSnapshot): number[] =>
  snapshot.counts.map((count) => count.posts.length);

describe('LibraryCounter', () => {
  it('starts idle with an empty count per creator, in order', () => {
    const counter = new LibraryCounter('tok', [B, A]);

    expect(counter.getSnapshot()).toEqual({
      status: 'idle',
      counts: [
        { creatorId: B, posts: [], complete: false },
        { creatorId: A, posts: [], complete: false },
      ],
    });
  });

  it('hands out the same snapshot until something changes', () => {
    const counter = new LibraryCounter('tok', [A]);

    expect(counter.getSnapshot()).toBe(counter.getSnapshot());
  });

  it('counts every creator in parallel and finishes done', async () => {
    serveCreators({ [A]: series(45, undefined, 'a'), [B]: series(5, undefined, 'b') });
    const counter = new LibraryCounter('tok', [A, B]);
    const statuses: string[] = [];
    counter.subscribe(() => statuses.push(counter.getSnapshot().status));

    counter.count(null);
    const snapshot = await settled(counter);

    expect(snapshot.status).toBe('done');
    expect(sizes(snapshot)).toEqual([45, 5]);
    expect(snapshot.counts.map((count) => count.complete)).toEqual([true, true]);
    expect(snapshot.counts.map((count) => count.creatorId)).toEqual([A, B]);
    expect(statuses[0]).toBe('counting');
    expect(statuses.at(-1)).toBe('done');
    expect(new Set(statuses)).toEqual(new Set(['counting', 'done']));
  });

  it('is counting, with the first pages in, before it is done', async () => {
    serveCreators({ [A]: series(45, undefined, 'a') });
    const counter = new LibraryCounter('tok', [A]);
    const seen: [string, number][] = [];
    counter.subscribe(() => {
      const snapshot = counter.getSnapshot();
      seen.push([snapshot.status, sizes(snapshot)[0] ?? -1]);
    });

    counter.count(null);
    await settled(counter);

    expect(seen).toEqual([
      ['counting', 0],
      ['counting', 20],
      ['counting', 40],
      ['counting', 45],
      ['done', 45],
    ]);
  });

  it('counts back only as far as the start date', async () => {
    serveCreators({ [A]: series(100, undefined, 'a') });
    const counter = new LibraryCounter('tok', [A]);

    counter.count(releasedAt(25));
    const snapshot = await settled(counter);

    expect(sizes(snapshot)).toEqual([40]);
    expect(snapshot.counts[0]?.complete).toBe(false);
  });

  it('reports an error when a creator cannot be listed', async () => {
    mockFetchFailing();
    const counter = new LibraryCounter('tok', [A]);

    counter.count(null);

    expect((await settled(counter)).status).toBe('error');
  });

  it('stops publishing once cancelled', async () => {
    const fetchMock = serveCreators({ [A]: series(100, undefined, 'a') });
    const counter = new LibraryCounter('tok', [A]);
    const listener = jest.fn();
    counter.subscribe(listener);

    const cancel = counter.count(null);
    cancel();
    await idle();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(counter.getSnapshot().status).toBe('counting');
    expect(sizes(counter.getSnapshot())).toEqual([0]);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('drops a page that was in flight when it was cancelled, and never settles', async () => {
    let cancel: () => void = () => undefined;
    serveCreators(
      { [A]: series(100, undefined, 'a') },
      later(() => {
        cancel();
      }),
    );
    const counter = new LibraryCounter('tok', [A]);
    const listener = jest.fn();
    counter.subscribe(listener);

    cancel = counter.count(null);
    await idle();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(counter.getSnapshot().status).toBe('counting');
    expect(sizes(counter.getSnapshot())).toEqual([0]);
  });

  it('does not report an error for a count that was cancelled', async () => {
    globalThis.fetch = jest.fn(async () => {
      await idle(5);
      throw new Error('offline');
    });
    const counter = new LibraryCounter('tok', [A]);

    const cancel = counter.count(null);
    cancel();
    await idle(30);

    expect(counter.getSnapshot().status).toBe('counting');
  });

  it('continues an earlier count instead of listing again', async () => {
    const requested: [string, number][] = [];
    serveCreators({ [A]: series(100, undefined, 'a') }, (id, offset) =>
      requested.push([id, offset]),
    );
    const counter = new LibraryCounter('tok', [A]);

    counter.count(releasedAt(25));
    await settled(counter);
    expect(requested).toEqual([
      [A, 0],
      [A, 20],
    ]);

    // A newer start date is already covered: nothing more is fetched.
    counter.count(releasedAt(10));
    expect((await settled(counter)).status).toBe('done');
    expect(requested).toHaveLength(2);
    expect(sizes(counter.getSnapshot())).toEqual([40]);

    // An older one carries on from the 40 posts already listed.
    counter.count(releasedAt(55));
    await settled(counter);
    expect(requested.slice(2)).toEqual([[A, 40]]);
    expect(sizes(counter.getSnapshot())).toEqual([60]);
  });

  it('keeps the counts of a cancelled count it already published', async () => {
    let cancel: () => void = () => undefined;
    const cancelSoon = later(() => {
      cancel();
    });
    serveCreators({ [A]: series(100, undefined, 'a') }, (_id, offset) => {
      if (offset === 20) {
        cancelSoon();
      }
    });
    const counter = new LibraryCounter('tok', [A]);

    cancel = counter.count(null);
    await idle();

    expect(sizes(counter.getSnapshot())).toEqual([20]);
  });

  it('stops notifying an unsubscribed listener', async () => {
    serveCreators({ [A]: series(5, undefined, 'a') });
    const counter = new LibraryCounter('tok', [A]);
    const listener = jest.fn();
    const unsubscribe = counter.subscribe(listener);
    unsubscribe();

    counter.count(null);
    await settled(counter);

    expect(listener).not.toHaveBeenCalled();
  });
});
