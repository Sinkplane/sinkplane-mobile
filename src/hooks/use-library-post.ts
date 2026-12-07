import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useOfflinePreferences } from '@/hooks/use-offline-preferences';
import type { VideoPost } from '@/shared';
import { logError } from '@/utils/log';
import { refreshLibraryPost } from '@/utils/offline/library-sync-runner';
import { readLibraryPost, type LibraryPost } from '@/utils/offline/offline-details';
import { offlineDb } from '@/utils/offline/offline-db';
import { keepsLibrary } from '@/utils/offline/offline-preferences';

const libraryPostKey = (postId: string) => ['offline-library', 'post', postId] as const;

interface LibraryPostSync {
  /** Floatplane's copy of the post, once loaded (online). */
  readonly post: VideoPost | undefined;
  readonly token: string | null | undefined;
}

/**
 * The library's copy of a post (details and comments) for the video page, when offline support is
 * on. Opening the page online refreshes it: the post's details and reactions, and its comments when
 * they're kept.
 */
export function useLibraryPost(postId: string, sync: LibraryPostSync): LibraryPost | undefined {
  const preferences = useOfflinePreferences();
  const enabled = keepsLibrary(preferences);
  const client = useQueryClient();
  const saved = useQuery({
    queryKey: libraryPostKey(postId),
    queryFn: async () => (await readLibraryPost(await offlineDb(), postId)) ?? null,
    enabled,
  });
  const { post, token } = sync;
  const withComments = preferences?.level === 'comments';
  useEffect(() => {
    if (!enabled || post?.id !== postId || token === null || token === undefined) {
      return;
    }
    refreshLibraryPost(token, post, withComments)
      .then(() => client.invalidateQueries({ queryKey: libraryPostKey(postId) }))
      .catch((error: unknown) => {
        logError('[Offline] Could not refresh a saved post', error);
      });
  }, [enabled, post, postId, token, withComments, client]);
  // Disabled (offline support off, or signed out), a copy cached earlier must not show.
  return enabled ? (saved.data ?? undefined) : undefined;
}
