import { File, Paths } from 'expo-file-system';

import type { DownloadTarget } from '@/utils/download-target';
import { logError } from '@/utils/log';

/**
 * The play queue ("up next"): videos to play after the current one, saved as one JSON file in the
 * documents directory so the queue survives restarts (what's playing doesn't).
 */
const QUEUE_FILE = 'play-queue.json';
/** Written first, then moved over the queue file, so a failed write never damages the saved queue. */
const TEMPORARY_QUEUE_FILE = 'play-queue.json.tmp';

/** Oldest-added videos beyond this are dropped when another one is added. */
export const MAX_QUEUE_LENGTH = 100;

/** What the queue keeps about a video: enough to list it and to start it. */
export interface QueueItem {
  readonly postId: string;
  readonly title: string;
  readonly channel?: string | undefined;
  readonly thumbnailUrl?: string | undefined;
  readonly durationSeconds?: number | undefined;
}

/** Where a queued video moves: to the front, or one place earlier / later. */
export type QueueMove = 'top' | 'up' | 'down';

export function queueItemOf({
  postId,
  title,
  channel,
  thumbnailUrl,
  durationSeconds,
}: DownloadTarget): QueueItem {
  return { postId, title, channel, thumbnailUrl, durationSeconds };
}

/** `item` at the end (once: a queued video stays where it is), keeping the newest `MAX_QUEUE_LENGTH`. */
export function appendItem(items: readonly QueueItem[], item: QueueItem): readonly QueueItem[] {
  if (items.some((queued) => queued.postId === item.postId)) {
    return items;
  }
  return [...items, item].slice(-MAX_QUEUE_LENGTH);
}

export function removeItem(items: readonly QueueItem[], postId: string): readonly QueueItem[] {
  return items.filter((item) => item.postId !== postId);
}

/** The first queued video other than `currentId` (the one playing, until it leaves the queue). */
export function nextItem(items: readonly QueueItem[], currentId?: string): QueueItem | undefined {
  return items.find((item) => item.postId !== currentId);
}

/** The index `move` takes the item at `from` to. */
function targetIndex(from: number, move: QueueMove, length: number): number {
  if (move === 'top') {
    return 0;
  }
  return Math.min(Math.max(from + (move === 'up' ? -1 : 1), 0), length - 1);
}

/** The queue with `postId` moved (unchanged when it isn't queued or can't move that way). */
export function moveItem(
  items: readonly QueueItem[],
  postId: string,
  move: QueueMove,
): readonly QueueItem[] {
  const from = items.findIndex((item) => item.postId === postId);
  const to = targetIndex(from, move, items.length);
  const item = items[from];
  if (item === undefined || to === from) {
    return items;
  }
  const rest = items.filter((_, index) => index !== from);
  return [...rest.slice(0, to), item, ...rest.slice(to)];
}

/** Total length of the queued videos whose duration is known, in seconds. */
function queueDuration(items: readonly QueueItem[]): number {
  return items.reduce((total, item) => total + (item.durationSeconds ?? 0), 0);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isOptional = (value: unknown, type: 'string' | 'number'): boolean =>
  value === undefined || typeof value === type;

/** A saved entry the queue can list and start (a damaged one is skipped rather than shown). */
function isQueueItem(value: unknown): value is QueueItem {
  return (
    isRecord(value) &&
    typeof value['postId'] === 'string' &&
    typeof value['title'] === 'string' &&
    isOptional(value['channel'], 'string') &&
    isOptional(value['thumbnailUrl'], 'string') &&
    isOptional(value['durationSeconds'], 'number')
  );
}

const queueFile = (): File => new File(Paths.document, QUEUE_FILE);

/** The saved queue (empty when there is none, or it can't be read). */
export function readQueue(): readonly QueueItem[] {
  try {
    const file = queueFile();
    if (!file.exists) {
      return [];
    }
    const saved: unknown = JSON.parse(file.textSync());
    return Array.isArray(saved) ? saved.filter(isQueueItem).slice(-MAX_QUEUE_LENGTH) : [];
  } catch (error) {
    logError('[PlayQueue] Could not read the saved queue', error);
    return [];
  }
}

/** Saves the queue (replacing the file only once the new copy is written); an empty one deletes it. */
export function writeQueue(items: readonly QueueItem[]): void {
  try {
    const file = queueFile();
    if (items.length > 0) {
      const temporary = new File(Paths.document, TEMPORARY_QUEUE_FILE);
      temporary.writeSync(JSON.stringify(items));
      temporary.moveSync(file, { overwrite: true });
    } else if (file.exists) {
      file.delete();
    }
  } catch (error) {
    logError('[PlayQueue] Could not save the queue', error);
  }
}

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** `12 min`, `1 h 12 min`, `2 h` (rounded to the minute; under a minute counts as one). */
function formatTotal(seconds: number): string {
  const minutes = Math.max(Math.round(seconds / SECONDS_PER_MINUTE), 1);
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const rest = minutes % MINUTES_PER_HOUR;
  if (hours === 0) {
    return `${String(rest)} min`;
  }
  return rest === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(rest)} min`;
}

/** `3 videos · 1 h 12 min` (without the length when no duration is known). */
export function queueSummary(items: readonly QueueItem[]): string {
  const count = `${String(items.length)} ${items.length === 1 ? 'video' : 'videos'}`;
  const seconds = queueDuration(items);
  return seconds > 0 ? `${count} · ${formatTotal(seconds)}` : count;
}
