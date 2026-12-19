/**
 * `react-native-zeroconf` on the fake network (`@test/mocks/lan`): `useZeroconf` "scans" while
 * enabled and returns the advertised TVs (registered with `jest.mock` in the suites' setup files).
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { Service, UseZeroconfOptions, UseZeroconfResult } from 'react-native-zeroconf';

import { mockLan, type ScanOptions } from '@test/mocks/lan';

const NO_SERVICES: Service[] = [];
const noop = (): undefined => undefined;

/** Counts the running scan while `enabled`, recording what it scans for. */
function useScan(enabled: boolean, scan: ScanOptions): void {
  const { type, protocol } = scan;
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    mockLan.activeScans += 1;
    mockLan.lastScan = { type, protocol };
    return () => {
      mockLan.activeScans -= 1;
    };
  }, [enabled, type, protocol]);
}

/** Only Sinkplane TVs are on the fake network. */
const findsTvs = ({ type, protocol }: ScanOptions): boolean =>
  type === 'sinkplane' && protocol === 'tcp';

export function useZeroconf({
  enabled = true,
  type,
  protocol,
}: UseZeroconfOptions = {}): UseZeroconfResult {
  const services = useSyncExternalStore(mockLan.subscribe, mockLan.services);
  const scan = { type, protocol };
  useScan(enabled, scan);
  return {
    services: enabled && findsTvs(scan) ? services : NO_SERVICES,
    isScanning: enabled,
    error: enabled ? mockLan.scanError : null,
    stop: noop,
    restart: noop,
  };
}
