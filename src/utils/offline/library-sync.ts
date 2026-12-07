import type { SQLiteDatabase } from 'expo-sqlite';

import { AssDass, type Video } from '@/shared';
import { fetchCreatorVideos, type CreatorPostsParams } from '@/utils/creator-posts-api';

import { fetchAllComments, fetchCaptionText, fetchPostDetail } from './library-api';
import { saveComments, savePostDetail, pendingPosts } from './offline-details';
import { writeTransaction } from './offline-db';
import { inRange } from './offline-preferences';
import { knownPostIds, savePosts } from './offline-posts';

/** Posts per list request (Floatplane's page size for a creator's posts). */
const LIBRARY_PAGE_SIZE = 20;

const listParams = (token: string): CreatorPostsParams => ({
  token,
  limit: LIBRARY_PAGE_SIZE,
  search: '',
  sort: AssDass.DESC,
  channel: undefined,
});

/** One page of a creator's posts, newest first, `offset` posts in. */
export const fetchLibraryPage = (
  token: string,
  creatorId: string,
  offset: number,
): Promise<Video[]> => fetchCreatorVideos(listParams(token), { id: creatorId, fetchAfter: offset });

/** Whether paging past `page` would only find posts outside the range (or none at all). */
export const isLastPage = (page: readonly Video[], since: string | null): boolean =>
  page.length < LIBRARY_PAGE_SIZE || page.some((video) => !inRange(video.releaseDate, since));

/** How far a creator's first full download has got (offsets count posts, newest first). */
export interface BackfillState {
  readonly offset: number;
  readonly done: boolean;
}

async function readBackfill(db: SQLiteDatabase, creatorId: string): Promise<BackfillState> {
  const row = await db.getFirstAsync<{ offset: number; done: number }>(
    'SELECT backfill_offset AS offset, backfill_done AS done FROM creator_sync WHERE creator_id = ?',
    creatorId,
  );
  return { offset: row?.offset ?? 0, done: row?.done === 1 };
}

export async function writeBackfill(
  db: SQLiteDatabase,
  creatorId: string,
  state: BackfillState,
): Promise<void> {
  await writeTransaction(db, async () => {
    await db.runAsync(
      'INSERT OR REPLACE INTO creator_sync (creator_id, backfill_offset, backfill_done) VALUES (?, ?, ?)',
      creatorId,
      state.offset,
      state.done ? 1 : 0,
    );
  });
}

interface CreatorSync {
  readonly db: SQLiteDatabase;
  readonly token: string;
  readonly creatorId: string;
  readonly since: string | null;
}

/**
 * Posts released since the last sync: pages from the newest post until one the library already
 * holds (or the end of the range), saving every page on the way.
 */
export async function syncNewPosts(sync: CreatorSync, signal: AbortSignal): Promise<void> {
  const { db, token, creatorId, since } = sync;
  let offset = 0;
  while (!signal.aborted) {
    const page = await fetchLibraryPage(token, creatorId, offset);
    const known = await knownPostIds(
      db,
      page.map((video) => video.id),
    );
    await savePosts(
      db,
      page.filter((video) => inRange(video.releaseDate, since)),
    );
    if (known.size > 0 || isLastPage(page, since)) {
      return;
    }
    offset += LIBRARY_PAGE_SIZE;
  }
}

/** Continues a creator's first download from where it stopped, back to the start of the range. */
export async function continueBackfill(sync: CreatorSync, signal: AbortSignal): Promise<void> {
  const { db, token, creatorId, since } = sync;
  let state = await readBackfill(db, creatorId);
  while (!state.done && !signal.aborted) {
    const page = await fetchLibraryPage(token, creatorId, state.offset);
    await savePosts(
      db,
      page.filter((video) => inRange(video.releaseDate, since)),
    );
    state = { offset: state.offset + page.length, done: isLastPage(page, since) };
    await writeBackfill(db, creatorId, state);
  }
}

/**
 * Fetches and saves one post's details and caption text, and its comments when they're kept.
 * False when the captions couldn't be fetched: the post stays pending for the next run.
 */
async function syncPostDetails(
  db: SQLiteDatabase,
  token: string,
  post: { readonly id: string; readonly withComments: boolean },
): Promise<boolean> {
  const detail = await fetchPostDetail(token, post.id);
  const captions = await fetchCaptionText(token, detail);
  await savePostDetail(db, detail, captions);
  if (post.withComments) {
    await saveComments(db, post.id, await fetchAllComments(token, post.id));
  }
  return captions !== undefined;
}

/** Posts fetched per round of the details sync. */
const DETAILS_BATCH = 25;
/** Failures in a row that end the run (Floatplane is probably unreachable). */
const MAX_FAILURES_IN_A_ROW = 3;

interface DetailsRun {
  readonly db: SQLiteDatabase;
  readonly token: string;
  readonly withComments: boolean;
  readonly signal: AbortSignal;
  /** Called after every post (synced or skipped). */
  readonly onProgress: () => void;
}

/** Progress of one details run: posts that failed (skipped until the next run) and the streak. */
class DetailsProgress {
  readonly skipped = new Set<string>();
  private failuresInARow = 0;

  /** Synced; or, with `retryLater`, saved but missing something (captions) to retry next run. */
  succeeded(postId: string, retryLater: boolean): void {
    this.failuresInARow = 0;
    if (retryLater) {
      this.skipped.add(postId);
    }
  }

  failed(postId: string): void {
    this.skipped.add(postId);
    this.failuresInARow += 1;
  }

  /** Too many failures in a row: Floatplane is probably unreachable. */
  get gaveUp(): boolean {
    return this.failuresInARow >= MAX_FAILURES_IN_A_ROW;
  }
}

const shouldStop = (run: DetailsRun, progress: DetailsProgress): boolean =>
  run.signal.aborted || progress.gaveUp;

async function nextBatch(run: DetailsRun, progress: DetailsProgress): Promise<string[]> {
  const ids = await pendingPosts(run.db, run.withComments, DETAILS_BATCH + progress.skipped.size);
  return ids.filter((id) => !progress.skipped.has(id));
}

async function syncOrSkip(
  run: DetailsRun,
  postId: string,
  progress: DetailsProgress,
): Promise<void> {
  try {
    const complete = await syncPostDetails(run.db, run.token, {
      id: postId,
      withComments: run.withComments,
    });
    progress.succeeded(postId, !complete);
  } catch {
    progress.failed(postId);
  }
  run.onProgress();
}

/**
 * Syncs details (and comments) of every post still missing them, newest first, one post at a time.
 * A post that fails is skipped until the next run.
 */
export async function syncPendingDetails(run: DetailsRun): Promise<void> {
  const progress = new DetailsProgress();
  let batch = await nextBatch(run, progress);
  while (batch.length > 0) {
    for (const postId of batch) {
      if (shouldStop(run, progress)) {
        return;
      }
      await syncOrSkip(run, postId, progress);
    }
    batch = await nextBatch(run, progress);
  }
}
