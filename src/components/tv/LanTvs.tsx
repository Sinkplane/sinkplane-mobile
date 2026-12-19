import { createContext, use, useEffect, type ReactElement, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { TV_STATUS_KEY } from '@/components/tv/use-tv-statuses';
import { useAppIsActive } from '@/hooks/use-app-is-active';
import { useLanTvScan } from '@/hooks/use-lan-tv-scan';
import type { LanTv } from '@/utils/tv/lan-tvs';

const LanTvsContext = createContext<readonly LanTv[]>([]);

/** Back in the foreground (or on another Wi-Fi network), the TVs' statuses are asked again. */
function useRefreshStatusesWhenScanning(scanning: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (scanning) {
      void queryClient.invalidateQueries({ queryKey: TV_STATUS_KEY });
    }
  }, [scanning, queryClient]);
}

/**
 * Looks for Sinkplane TVs on the local network while `active` (signed in, offline setup done) and
 * the app is in the foreground; `useLanTvs()` reads what it found.
 */
export function LanTvsProvider({
  active,
  children,
}: Readonly<{ active: boolean; children: ReactNode }>): ReactElement {
  const appActive = useAppIsActive();
  const scanning = active && appActive;
  const tvs = useLanTvScan(scanning);
  useRefreshStatusesWhenScanning(scanning);
  return <LanTvsContext value={tvs}>{children}</LanTvsContext>;
}

/** The Sinkplane TVs on the local network right now (none outside a scanning `LanTvsProvider`). */
export function useLanTvs(): readonly LanTv[] {
  return use(LanTvsContext);
}
