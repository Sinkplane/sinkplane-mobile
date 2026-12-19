import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { PlayOnTvRows, playErrorMessage } from '@/components/tv/PlayOnTvRows';
import { TvRequestError } from '@/utils/tv/tv-request';
import { renderWithLanTvs, settleTvRequests, updateTv } from '@test/lan-helpers';
import { mockLan } from '@test/mocks/lan';

const LIVING_ROOM = { id: 'tv-1', name: 'Living Room', signedIn: true };

async function renderRows(onPlaying = jest.fn()) {
  await renderWithLanTvs(<PlayOnTvRows postId="post-42" onPlaying={onPlaying} />);
  return onPlaying;
}

describe('PlayOnTvRows', () => {
  it('offers each signed-in TV, not the signed-out or unreachable ones', async () => {
    mockLan.addTv(LIVING_ROOM);
    mockLan.addTv({ id: 'tv-2', name: 'Bedroom', signedIn: false });
    mockLan.addTv({ id: 'tv-3', name: 'Basement', signedIn: true, reachable: false });

    await renderRows();

    expect(await screen.findByTestId('tv-play-tv-1')).toHaveTextContent('Play on Living Room');
    expect(screen.queryByTestId('tv-play-tv-2')).toBeNull();
    expect(screen.queryByTestId('tv-play-tv-3')).toBeNull();
  });

  it('shows nothing without a signed-in TV', async () => {
    mockLan.addTv({ signedIn: false });

    await renderRows();

    await waitFor(() => {
      expect(mockLan.connections).toHaveLength(1);
    });
    await settleTvRequests();
    expect(screen.toJSON()).toBeNull();
  });

  it('plays the post on the pressed TV, then reports it', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    const onPlaying = await renderRows();

    await fireEvent.press(await screen.findByTestId('tv-play-tv-1'));

    await waitFor(() => {
      expect(onPlaying).toHaveBeenCalledTimes(1);
    });
    await settleTvRequests();
    expect(tv.plays).toEqual(['post-42']);
  });

  it('says it is sending, and takes no other press, until the TV answers', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    mockLan.addTv({ id: 'tv-2', name: 'Bedroom', signedIn: true });
    await renderRows();
    const row = await screen.findByTestId('tv-play-tv-1');
    await screen.findByTestId('tv-play-tv-2');
    await updateTv(tv.id, { answers: false });

    await fireEvent.press(row);

    await waitFor(() => {
      expect(screen.getByTestId('tv-play-tv-1')).toHaveTextContent('Sending to Living Room…');
    });
    expect(screen.getByTestId('tv-play-tv-1')).toBeDisabled();
    expect(screen.getByTestId('tv-play-tv-2')).toHaveTextContent('Play on Bedroom');
    expect(screen.getByTestId('tv-play-tv-2')).toBeDisabled();
  });

  it('says so when the TV signed out in the meantime', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    const onPlaying = await renderRows();
    const row = await screen.findByTestId('tv-play-tv-1');
    await updateTv(tv.id, { signedIn: false });

    await fireEvent.press(row);

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      'Living Room is signed out.',
    );
    expect(onPlaying).not.toHaveBeenCalled();
    expect(screen.getByTestId('tv-play-tv-1')).toHaveTextContent('Play on Living Room');
  });

  it("says so when the TV can't be reached", async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    await renderRows();
    const row = await screen.findByTestId('tv-play-tv-1');
    await updateTv(tv.id, { reachable: false });

    await fireEvent.press(row);

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      "Couldn't reach Living Room. Make sure Sinkplane is open on it.",
    );
  });

  it('drops the rows and the error when the TV leaves the network', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    await renderRows();
    const row = await screen.findByTestId('tv-play-tv-1');
    await updateTv(tv.id, { reachable: false });

    await fireEvent.press(row);
    expect(await screen.findByTestId('tv-play-error')).toBeTruthy();

    await act(() => {
      mockLan.removeTv(tv.id);
    });
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());

    expect(screen.toJSON()).toBeNull();
  });
});

describe('playErrorMessage', () => {
  const tv = { id: 'tv-1', name: 'Den', host: 'den.local', port: 1 };

  it.each([
    [new TvRequestError('signed-out'), 'Den is signed out.'],
    [new TvRequestError('unreachable'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
    [new TvRequestError('bad-request'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
    [new Error('signed-out'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
  ])('explains %s', (error, message) => {
    expect(playErrorMessage(tv, error)).toBe(message);
  });
});
