import type { Video } from '@/shared';
import { formatBytes } from '@/utils/download-options';

import { MAX_COMMENTS_PER_POST } from './library-api';
import { fetchLibraryPage, isLastPage, type BackfillState } from './library-sync';
import { inRange, type OfflineLevel } from './offline-preferences';

/**
 * The wizard counts what a range holds by listing each creator's posts (Floatplane has no count
 * endpoint), newest first. A count only grows: picking an older start date continues it, a newer
 * one just filters what it already has.
 */
export interface CreatorCount {
  readonly creatorId: string;
  /** Every post listed so far, newest first (may run past the start date). */
  readonly posts: readonly Video[];
  /** True once the creator's whole collection has been listed. */
  readonly complete: boolean;
}

export const emptyCount = (creatorId: string): CreatorCount => ({
  creatorId,
  posts: [],
  complete: false,
});

/** Whether the count already reaches back past `since` (or covers everything). */
function covers(count: CreatorCount, since: string | null): boolean {
  return count.complete || count.posts.some((video) => !inRange(video.releaseDate, since));
}

export interface CountOptions {
  readonly since: string | null;
  readonly signal: AbortSignal;
  /** Called with the count after every page. */
  readonly onPage: (count: CreatorCount) => void;
}

/** Lists more of the creator's posts until the count covers `since` (or `signal` aborts). */
export async function extendCount(
  token: string,
  count: CreatorCount,
  options: CountOptions,
): Promise<CreatorCount> {
  let current = count;
  while (!covers(current, options.since) && !options.signal.aborted) {
    const page = await fetchLibraryPage(token, current.creatorId, current.posts.length);
    current = {
      creatorId: current.creatorId,
      posts: [...current.posts, ...page],
      complete: isLastPage(page, null),
    };
    options.onPage(current);
  }
  return current;
}

/** The counted posts inside the range. */
export const postsInRange = (count: CreatorCount, since: string | null): Video[] =>
  count.posts.filter((video) => inRange(video.releaseDate, since));

/** Where the library's download of this creator stands once the counted posts are saved. */
export const backfillFromCount = (count: CreatorCount, since: string | null): BackfillState => ({
  offset: count.posts.length,
  done: covers(count, since),
});

/** Rough bytes per second of video for its caption text (~150 spoken words a minute). */
const CAPTION_BYTES_PER_SECOND = 15;
/** Rough bytes of one saved comment (text, author, reactions) plus its share of the index. */
const COMMENT_BYTES = 700;
/** A post's details and index entry, relative to its list entry. */
const DETAIL_FACTOR = 3;

export interface LibraryEstimate {
  readonly posts: number;
  readonly bytes: number;
}

const commentsKept = (video: Video): number => Math.min(video.comments, MAX_COMMENTS_PER_POST);

/** What keeping `posts` at `level` would take on the device (an estimate). */
export function estimateLibrary(posts: readonly Video[], level: OfflineLevel): LibraryEstimate {
  if (level === 'none') {
    return { posts: 0, bytes: 0 };
  }
  const bytes = posts.reduce(
    (sum, video) =>
      sum +
      JSON.stringify(video).length * DETAIL_FACTOR +
      video.metadata.videoDuration * CAPTION_BYTES_PER_SECOND +
      (level === 'comments' ? commentsKept(video) * COMMENT_BYTES : 0),
    0,
  );
  return { posts: posts.length, bytes: Math.round(bytes) };
}

/** `1,234 posts · about 18 MB`. */
export function describeEstimate({ posts, bytes }: LibraryEstimate): string {
  const count = posts === 1 ? '1 post' : `${posts.toLocaleString('en-US')} posts`;
  return `${count} · about ${formatBytes(bytes)}`;
}
