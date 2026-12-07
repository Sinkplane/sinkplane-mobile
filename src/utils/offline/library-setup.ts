import type { Creator } from '@/shared';

import { backfillFromCount, postsInRange, type CreatorCount } from './library-estimate';
import { writeBackfill } from './library-sync';
import {
  clearLibrary,
  markLibraryChanged,
  stopLibrarySync,
  syncLibrary,
} from './library-sync-runner';
import { deleteAllComments } from './offline-details';
import { offlineDb } from './offline-db';
import {
  keepsLibrary,
  writeOfflinePreferences,
  type OfflinePreferences,
} from './offline-preferences';
import { deletePostsBefore, savePosts, saveCreators } from './offline-posts';

export interface LibraryChoice {
  readonly token: string;
  readonly preferences: OfflinePreferences;
  readonly creators: readonly Creator[];
  /** What the wizard listed while counting: saved right away instead of being fetched again. */
  readonly counts: readonly CreatorCount[];
}

/** Saves the counted posts and where each creator's download continues from. */
async function seedLibrary(choice: LibraryChoice): Promise<void> {
  const { since } = choice.preferences;
  const db = await offlineDb();
  if (since !== null) {
    await deletePostsBefore(db, since);
  }
  if (choice.preferences.level !== 'comments') {
    await deleteAllComments(db);
  }
  await saveCreators(db, choice.creators);
  for (const count of choice.counts) {
    await savePosts(db, postsInRange(count, since));
    await writeBackfill(db, count.creatorId, backfillFromCount(count, since));
  }
}

/**
 * Applies the wizard's choice: none deletes the library; otherwise the counted posts are saved,
 * posts older than the range removed, and the sync started for the rest (details, comments).
 * The choice is saved last, so a failure leaves the wizard to try again.
 */
export async function applyLibraryChoice(choice: LibraryChoice): Promise<void> {
  if (keepsLibrary(choice.preferences)) {
    await stopLibrarySync();
    await seedLibrary(choice);
    markLibraryChanged();
  } else {
    await clearLibrary();
  }
  await writeOfflinePreferences(choice.preferences);
  if (keepsLibrary(choice.preferences)) {
    void syncLibrary(choice);
  }
}
