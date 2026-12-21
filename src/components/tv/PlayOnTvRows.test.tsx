import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { PlayOnTvRows, playErrorMessage } from '@/components/tv/PlayOnTvRows';
import { TvRequestError } from '@/utils/tv/tv-request';
import { renderWithLanTvs, settleTvRequests, updateTv } from '@test/lan-helpers';
import { mockLan } from '@test/mocks/lan';

const LIVING_ROOM = { id: 'tv-1', name: 'Living Room', signedIn: true };
/** How long the phone waits for a TV's answer (`tv-request`). */
const REQUEST_TIMEOUT_MS = 4000;

async function renderRows(onDone = jest.fn()) {
  await renderWithLanTvs(<PlayOnTvRows postId="post-42" onDone={onDone} />);
  return onDone;
}

describe('PlayOnTvRows', () => {
  let announce: jest.SpyInstance;

  beforeEach(() => {
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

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
    const onDone = await renderRows();

    await fireEvent.press(await screen.findByTestId('tv-play-tv-1'));

    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    await settleTvRequests();
    expect(tv.plays).toEqual(['post-42']);
    expect(tv.queued).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('adds the post to the pressed TV queue, announces it, then reports it', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    const onDone = await renderRows();

    await fireEvent.press(await screen.findByTestId('tv-queue-tv-1'));

    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    await settleTvRequests();
    expect(tv.queued).toEqual(['post-42']);
    expect(tv.plays).toEqual([]);
    expect(announce).toHaveBeenCalledWith('Added to the queue on Living Room');
  });

  it('offers Add to queue only on TVs that list the feature', async () => {
    mockLan.addTv(LIVING_ROOM);
    mockLan.addTv({ id: 'tv-2', name: 'Bedroom', signedIn: true, features: [] });

    await renderRows();

    expect(await screen.findByTestId('tv-queue-tv-1')).toHaveTextContent(
      'Add to queue on Living Room',
    );
    expect(await screen.findByTestId('tv-play-tv-2')).toHaveTextContent('Play on Bedroom');
    expect(screen.queryByTestId('tv-queue-tv-2')).toBeNull();
  });

  it('groups the rows per TV, in TV order (sorted by name)', async () => {
    mockLan.addTv(LIVING_ROOM);
    mockLan.addTv({ id: 'tv-2', name: 'Bedroom', signedIn: true });

    await renderRows();

    await screen.findByTestId('tv-queue-tv-2');
    expect(
      screen
        .getAllByRole('button')
        .map((row) => String((row.props as { testID?: unknown }).testID)),
    ).toEqual(['tv-play-tv-2', 'tv-queue-tv-2', 'tv-play-tv-1', 'tv-queue-tv-1']);
  });

  it('says it is adding, and disables every row, until the TV answers', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    await renderRows();
    const row = await screen.findByTestId('tv-queue-tv-1');
    await updateTv(tv.id, { answers: false });

    await fireEvent.press(row);

    await waitFor(() => {
      expect(screen.getByTestId('tv-queue-tv-1')).toHaveTextContent(
        'Adding to the queue on Living Room…',
      );
    });
    expect(screen.getByTestId('tv-queue-tv-1')).toBeDisabled();
    expect(screen.getByTestId('tv-play-tv-1')).toHaveTextContent('Play on Living Room');
    expect(screen.getByTestId('tv-play-tv-1')).toBeDisabled();
  });

  it("says so when the TV can't load the video", async () => {
    const tv = mockLan.addTv({ ...LIVING_ROOM, queueError: 'unavailable' });
    const onDone = await renderRows();

    await fireEvent.press(await screen.findByTestId('tv-queue-tv-1'));

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      "Living Room couldn't load this video.",
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    expect(tv.queued).toEqual([]);
    expect(screen.getByTestId('tv-queue-tv-1')).toHaveTextContent('Add to queue on Living Room');
  });

  it('tells to check the queue when the TV got an add but never answered', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    const onDone = await renderRows();
    const row = await screen.findByTestId('tv-queue-tv-1');
    await updateTv(tv.id, { answers: false });

    jest.useFakeTimers();
    await fireEvent.press(row);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    });

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      "Living Room didn't answer. Check its queue before adding the video again.",
    );
    expect(tv.requests.some((line) => line.includes('"queue"'))).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('keeps the unreachable note for a play that got no answer', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    await renderRows();
    const row = await screen.findByTestId('tv-play-tv-1');
    await updateTv(tv.id, { answers: false });

    jest.useFakeTimers();
    await fireEvent.press(row);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    });

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      "Couldn't reach Living Room. Make sure Sinkplane is open on it.",
    );
  });

  it.each([
    ['queue', 'tv-queue-tv-1'],
    ['play', 'tv-play-tv-1'],
  ])('does nothing when the rows are gone before the TV answers a %s', async (_action, testID) => {
    const tv = mockLan.addTv(LIVING_ROOM);
    const onDone = await renderRows();
    const row = await screen.findByTestId(testID);
    await updateTv(tv.id, { holdReplies: true });
    await fireEvent.press(row);
    await waitFor(() => {
      expect(tv.held).toHaveLength(1);
    });

    await screen.unmount();
    await act(() => {
      mockLan.release(tv.id);
    });
    await settleTvRequests();

    expect(onDone).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('says so when the TV signed out before the add', async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    await renderRows();
    const row = await screen.findByTestId('tv-queue-tv-1');
    await updateTv(tv.id, { signedIn: false });

    await fireEvent.press(row);

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      'Living Room is signed out.',
    );
  });

  it("says so when the TV can't be reached for an add", async () => {
    const tv = mockLan.addTv(LIVING_ROOM);
    await renderRows();
    const row = await screen.findByTestId('tv-queue-tv-1');
    await updateTv(tv.id, { reachable: false });

    await fireEvent.press(row);

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      "Couldn't reach Living Room. Make sure Sinkplane is open on it.",
    );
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
    const onDone = await renderRows();
    const row = await screen.findByTestId('tv-play-tv-1');
    await updateTv(tv.id, { signedIn: false });

    await fireEvent.press(row);

    expect(await screen.findByTestId('tv-play-error')).toHaveTextContent(
      'Living Room is signed out.',
    );
    expect(onDone).not.toHaveBeenCalled();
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
    ['queue' as const, "Den didn't answer. Check its queue before adding the video again."],
    ['play' as const, "Couldn't reach Den. Make sure Sinkplane is open on it."],
  ])('explains no-answer for %s', (action, message) => {
    expect(playErrorMessage(tv, new TvRequestError('no-answer'), action)).toBe(message);
  });

  it('explains the other codes the same for an add', () => {
    expect(playErrorMessage(tv, new TvRequestError('unavailable'), 'queue')).toBe(
      "Den couldn't load this video.",
    );
    expect(playErrorMessage(tv, new TvRequestError('signed-out'), 'queue')).toBe(
      'Den is signed out.',
    );
    expect(playErrorMessage(tv, new TvRequestError('unreachable'), 'queue')).toBe(
      "Couldn't reach Den. Make sure Sinkplane is open on it.",
    );
  });

  it.each([
    [new TvRequestError('signed-out'), 'Den is signed out.'],
    [new TvRequestError('unavailable'), "Den couldn't load this video."],
    [new TvRequestError('unreachable'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
    [new TvRequestError('bad-request'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
    [new Error('unavailable'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
    [new Error('signed-out'), "Couldn't reach Den. Make sure Sinkplane is open on it."],
  ])('explains %s', (error, message) => {
    expect(playErrorMessage(tv, error)).toBe(message);
  });
});
