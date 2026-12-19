import { act, renderHook } from '@testing-library/react-native';
import type { ZeroconfError } from 'react-native-zeroconf';

import { useLanTvScan } from '@/hooks/use-lan-tv-scan';
import * as logModule from '@/utils/log';
import { mockLan } from '@test/mocks/lan';

describe('useLanTvScan', () => {
  it('scans for _sinkplane._tcp and lists the TVs found, as they come and go', async () => {
    mockLan.addTv({ id: 'tv-1', name: 'Living Room' });
    const { result } = await renderHook(() => useLanTvScan(true));

    expect(mockLan.activeScans).toBe(1);
    expect(mockLan.lastScan).toEqual({ type: 'sinkplane', protocol: 'tcp' });
    expect(result.current.map((tv) => tv.name)).toEqual(['Living Room']);

    await act(() => {
      mockLan.addTv({ id: 'tv-2', name: 'Bedroom' });
    });
    expect(result.current.map((tv) => tv.name)).toEqual(['Bedroom', 'Living Room']);

    await act(() => {
      mockLan.removeTv('tv-1');
    });
    expect(result.current.map((tv) => tv.name)).toEqual(['Bedroom']);
  });

  it("doesn't scan or list anything while disabled", async () => {
    mockLan.addTv();
    const { result, rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useLanTvScan(enabled),
      { initialProps: { enabled: true } },
    );
    expect(result.current).toHaveLength(1);

    await rerender({ enabled: false });

    expect(mockLan.activeScans).toBe(0);
    expect(result.current).toEqual([]);
  });

  it('keeps the same list between renders while nothing changes', async () => {
    mockLan.addTv();
    const { result, rerender } = await renderHook(() => useLanTvScan(true));
    const first = result.current;

    await rerender({});

    expect(result.current).toBe(first);
  });

  it('logs a scan error (e.g. local network access denied)', async () => {
    const logError = jest.spyOn(logModule, 'logError').mockImplementation(() => undefined);
    const error = Object.assign(new Error('denied'), {
      code: -65570,
      domain: 'DNSSD',
    }) as ZeroconfError;
    mockLan.scanError = error;

    await renderHook(() => useLanTvScan(true));

    expect(logError).toHaveBeenCalledWith('[TV] Scan failed:', error);
    logError.mockRestore();
  });

  it('logs nothing without an error', async () => {
    const logError = jest.spyOn(logModule, 'logError').mockImplementation(() => undefined);

    await renderHook(() => useLanTvScan(true));

    expect(logError).not.toHaveBeenCalled();
    logError.mockRestore();
  });
});
