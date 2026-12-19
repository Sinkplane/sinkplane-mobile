import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { promptCopy, TvSignInPrompt } from '@/components/tv/TvSignInPrompt';
import { renderWithLanTvs, updateTv } from '@test/lan-helpers';
import { mockLan } from '@test/mocks/lan';
import { mockWebBrowser } from '@test/mocks/expo-web-browser';
import { askFor, SIGN_IN_URL, title } from '@test/tv-sign-in-helpers';

let mockPathname = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPathname }));

beforeEach(() => {
  mockPathname = '/';
});

async function renderPrompt(): ReturnType<typeof renderWithLanTvs> {
  const view = await renderWithLanTvs(<TvSignInPrompt />);
  return view;
}

describe('TvSignInPrompt', () => {
  it('asks to sign in a signed-out TV, quoting the code it shows', async () => {
    mockLan.addTv({ name: 'Living Room', userCode: 'MKCB-YRWE' });

    await renderPrompt();

    await askFor('Living Room');
    expect(screen.getByTestId('tv-sign-in-message')).toHaveTextContent(
      'Living Room is on this Wi-Fi network and signed out. Check that it shows the code MKCB-YRWE, then approve it with your Floatplane account.',
    );
    expect(screen.getByTestId('tv-sign-in-start')).toHaveTextContent('Sign in');
    expect(screen.getByTestId('tv-sign-in-dismiss')).toHaveTextContent('Not now');
  });

  it("doesn't ask about signed-in TVs, TVs between codes, or without TVs", async () => {
    mockLan.addTv({ signedIn: true });
    mockLan.addTv({ userCode: null });

    await renderPrompt();

    await waitFor(() => {
      expect(mockLan.connections).toHaveLength(2);
    });
    expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
  });

  it('asks about the signed-out TV when another one is signed in', async () => {
    mockLan.addTv({ id: 'tv-1', name: 'Attic', signedIn: true });
    mockLan.addTv({ id: 'tv-2', name: 'Bedroom', userCode: 'MKCB-YRWE' });

    await renderPrompt();

    await askFor('Bedroom');
    expect(screen.getByTestId('tv-sign-in-message')).toHaveTextContent(/code MKCB-YRWE/);
  });

  it("doesn't ask over a player page", async () => {
    mockPathname = '/video/post-1';
    mockLan.addTv();

    await renderPrompt();

    await waitFor(() => {
      expect(mockLan.connections).toHaveLength(1);
    });
    expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
  });

  it('opens the sign-in page, waits, then confirms once the TV is in', async () => {
    const tv = mockLan.addTv({ name: 'Living Room', userCode: 'MKCB-YRWE' });
    const { client } = await renderPrompt();
    await askFor('Living Room');

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(mockWebBrowser.opened).toEqual([SIGN_IN_URL]);
    });
    expect(title()).toHaveTextContent('Signing in Living Room…');
    expect(screen.getByTestId('tv-sign-in-message')).toHaveTextContent(
      'Approve the code MKCB-YRWE on the Floatplane page. This updates once your TV is signed in.',
    );
    expect(screen.getByTestId('tv-sign-in-dismiss')).toHaveTextContent('Cancel');

    await updateTv(tv.id, { signedIn: true });
    await act(() => client.invalidateQueries());

    await waitFor(() => {
      expect(title()).toHaveTextContent('Living Room is signed in');
    });
    expect(screen.getByTestId('tv-sign-in-message')).toHaveTextContent(
      'Long-press a video to play it on Living Room.',
    );
    expect(mockWebBrowser.dismissals).toBe(1);

    await fireEvent.press(screen.getByTestId('tv-sign-in-done'));
    expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
  });

  it('Not now hides the question for that TV, but not for another one', async () => {
    mockLan.addTv({ id: 'tv-1', name: 'Living Room' });
    const { client } = await renderPrompt();
    await askFor('Living Room');

    await fireEvent.press(screen.getByTestId('tv-sign-in-dismiss'));
    await act(() => client.invalidateQueries());
    expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();

    await act(() => {
      mockLan.addTv({ id: 'tv-2', name: 'Bedroom' });
    });
    await askFor('Bedroom');
  });

  it('Cancel stops waiting and hides the question', async () => {
    mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-dismiss')).toHaveTextContent('Cancel');
    });

    await fireEvent.press(screen.getByTestId('tv-sign-in-dismiss'));

    expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
  });

  it('tapping outside the sheet is "Not now"', async () => {
    mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');

    const backdrop = screen.getByTestId('tv-sign-in-sheet-backdrop');
    expect(backdrop).toHaveAccessibleName('Not now');
    await fireEvent.press(backdrop);

    expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
  });
});

describe('promptCopy', () => {
  const tv = { id: 'tv-1', name: 'Den', host: 'den.local', port: 1 };

  it('words each step', () => {
    expect(promptCopy({ kind: 'ask', tv, userCode: 'ABCD-EFGH' }).title).toBe('Sign in to Den?');
    expect(promptCopy({ kind: 'waiting', tv, userCode: 'ABCD-EFGH' }).title).toBe(
      'Signing in Den…',
    );
    expect(promptCopy({ kind: 'done', tv })).toEqual({
      title: 'Den is signed in',
      message: 'Long-press a video to play it on Den.',
    });
  });
});
