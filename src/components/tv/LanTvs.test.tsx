import type { ReactElement } from 'react';
import { Text } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';

import { useLanTvs } from '@/components/tv/LanTvs';
import { tvStatusQuery, useTvStatuses } from '@/components/tv/use-tv-statuses';
import { driveAppState } from '@test/app-state';
import { renderWithLanTvs, updateTv } from '@test/lan-helpers';
import { mockLan } from '@test/mocks/lan';

function TvNames(): ReactElement {
  return (
    <Text testID="tv-names">
      {useLanTvs()
        .map((tv) => tv.name)
        .join(',')}
    </Text>
  );
}

function TvStatuses(): ReactElement {
  const statuses = useTvStatuses(useLanTvs());
  return (
    <Text testID="tv-statuses">
      {statuses.map(({ tv, status }) => `${tv.id}:${String(status.signedIn)}`).join(',')}
    </Text>
  );
}

describe('LanTvsProvider', () => {
  it('lists the TVs on the network while active', async () => {
    mockLan.addTv({ name: 'Living Room' });
    mockLan.addTv({ name: 'Bedroom' });

    await renderWithLanTvs(<TvNames />);

    expect(screen.getByTestId('tv-names')).toHaveTextContent('Bedroom,Living Room');
  });

  it("doesn't scan while inactive (signed out), and asks no TV anything", async () => {
    mockLan.addTv();

    await renderWithLanTvs(<TvStatuses />, false);

    expect(mockLan.activeScans).toBe(0);
    expect(mockLan.connections).toEqual([]);
    expect(screen.getByTestId('tv-statuses')).toHaveTextContent('');
  });

  it('stops scanning in the background and asks the TVs again when back', async () => {
    const setAppState = driveAppState();
    const tv = mockLan.addTv({ id: 'tv-1', signedIn: false });
    await renderWithLanTvs(<TvStatuses />);
    await waitFor(() => {
      expect(screen.getByTestId('tv-statuses')).toHaveTextContent('tv-1:false');
    });

    await setAppState('background');
    expect(mockLan.activeScans).toBe(0);
    expect(screen.getByTestId('tv-statuses')).toHaveTextContent('');

    await updateTv(tv.id, { signedIn: true });
    await setAppState('active');

    expect(mockLan.activeScans).toBe(1);
    await waitFor(() => {
      expect(screen.getByTestId('tv-statuses')).toHaveTextContent('tv-1:true');
    });
  });

  it('asks only the TVs again when scanning starts, leaving other queries alone', async () => {
    mockLan.addTv({ id: 'tv-1' });
    const { client, rerender } = await renderWithLanTvs(<TvStatuses />, false);
    client.setQueryData(['unrelated'], 1);

    await rerender(<TvStatuses />, true);

    await waitFor(() => {
      expect(screen.getByTestId('tv-statuses')).toHaveTextContent('tv-1:false');
    });
    expect(client.getQueryState(['unrelated'])?.isInvalidated).toBe(false);
  });

  it('gives no TVs outside a provider', async () => {
    mockLan.addTv();

    await render(<TvNames />);

    expect(screen.getByTestId('tv-names')).toHaveTextContent('');
  });
});

describe('useTvStatuses', () => {
  it('leaves out the TVs that do not answer, keeping the list order', async () => {
    mockLan.addTv({ id: 'tv-a', name: 'A', signedIn: true });
    mockLan.addTv({ id: 'tv-b', name: 'B', reachable: false });
    mockLan.addTv({ id: 'tv-c', name: 'C' });

    await renderWithLanTvs(<TvStatuses />);

    await waitFor(() => {
      expect(screen.getByTestId('tv-statuses')).toHaveTextContent('tv-a:true,tv-c:false');
    });
  });
});

describe('tvStatusQuery', () => {
  it('keys the status by TV id and address, reused for 5 s, retried once', () => {
    const tv = { id: 'tv-1', name: 'Den', host: 'den.local', port: 4000 };

    expect(tvStatusQuery(tv, 3000)).toMatchObject({
      queryKey: ['tv-status', 'tv-1', 'den.local', 4000],
      staleTime: 5000,
      retry: 1,
      refetchInterval: 3000,
    });
  });
});
