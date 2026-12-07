import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';

import { applyLibraryChoice, type LibraryChoice } from '@/utils/offline/library-setup';
import {
  readOfflinePreferences,
  type OfflinePreferences,
} from '@/utils/offline/offline-preferences';

const PREFERENCES_KEY = ['offline-preferences'] as const;

/**
 * The offline support choice: undefined while it's read, null until the first-run wizard has been
 * completed.
 */
export function useOfflinePreferences(): OfflinePreferences | null | undefined {
  const { data } = useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: readOfflinePreferences,
    staleTime: Infinity,
  });
  return data;
}

/** Applies (and saves) a choice from the wizard. */
export function useApplyLibraryChoice(): UseMutationResult<void, Error, LibraryChoice> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: applyLibraryChoice,
    onSuccess: (_result, choice: LibraryChoice) => {
      client.setQueryData(PREFERENCES_KEY, choice.preferences);
    },
  });
}
