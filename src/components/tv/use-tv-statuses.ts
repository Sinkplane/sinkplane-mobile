import { useQueries, type QueryKey } from '@tanstack/react-query';

import type { TvStatus } from '@/shared';
import type { LanTv } from '@/utils/tv/lan-tvs';
import { fetchTvStatus } from '@/utils/tv/tv-request';

/** Every TV status query starts with this key. */
export const TV_STATUS_KEY = ['tv-status'] as const;

/** A status this fresh is reused (the sheet and the sign-in prompt share it). */
const STATUS_STALE_MS = 5000;

interface TvStatusQuery {
  readonly queryKey: QueryKey;
  readonly queryFn: () => Promise<TvStatus>;
  readonly staleTime: number;
  readonly retry: number;
  readonly refetchInterval: number | false;
}

export interface TvWithStatus {
  readonly tv: LanTv;
  readonly status: TvStatus;
}

/** The status query of one TV, refetched every `refetchInterval` ms (or not, with `false`). */
export function tvStatusQuery(tv: LanTv, refetchInterval: number | false): TvStatusQuery {
  return {
    queryKey: [...TV_STATUS_KEY, tv.id, tv.host, tv.port],
    queryFn: () => fetchTvStatus(tv),
    staleTime: STATUS_STALE_MS,
    retry: 1,
    refetchInterval,
  };
}

/** The status of each TV that answered (in `tvs` order); TVs that didn't are left out. */
export function useTvStatuses(
  tvs: readonly LanTv[],
  refetchInterval: number | false = false,
): readonly TvWithStatus[] {
  return useQueries({
    queries: tvs.map((tv) => tvStatusQuery(tv, refetchInterval)),
    combine: (results) =>
      tvs.flatMap((tv, index) => {
        const status = results[index]?.data;
        return status === undefined ? [] : [{ tv, status }];
      }),
  });
}
