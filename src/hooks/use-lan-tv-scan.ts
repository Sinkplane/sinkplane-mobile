import { useEffect, useMemo } from 'react';
import { useZeroconf } from 'react-native-zeroconf';

import { COMPANION_SERVICE_PROTOCOL, COMPANION_SERVICE_TYPE } from '@/shared';
import { logError } from '@/utils/log';
import { lanTvsOf, type LanTv } from '@/utils/tv/lan-tvs';

const NO_TVS: readonly LanTv[] = [];

/**
 * The Sinkplane TVs on the local network (Bonjour `_sinkplane._tcp`), scanning only while
 * `enabled`. The first scan asks for iOS's local network permission; without it nothing is found.
 */
export function useLanTvScan(enabled: boolean): readonly LanTv[] {
  const { services, error } = useZeroconf({
    type: COMPANION_SERVICE_TYPE,
    protocol: COMPANION_SERVICE_PROTOCOL,
    enabled,
  });
  useEffect(() => {
    if (error !== null) {
      logError('[TV] Scan failed:', error);
    }
  }, [error]);
  return useMemo(() => (enabled ? lanTvsOf(services) : NO_TVS), [enabled, services]);
}
