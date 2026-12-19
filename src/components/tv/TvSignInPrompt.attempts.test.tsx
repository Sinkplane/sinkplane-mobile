import { Platform } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { TvSignInPrompt } from '@/components/tv/TvSignInPrompt';
import * as logModule from '@/utils/log';
import { releaseTv, renderWithLanTvs, updateTv } from '@test/lan-helpers';
import { mockLan } from '@test/mocks/lan';
import { mockWebBrowser } from '@test/mocks/expo-web-browser';
import { askFor, OLD_SIGN_IN_URL, SIGN_IN_URL, title } from '@test/tv-sign-in-helpers';

jest.mock('expo-router', () => ({ usePathname: () => '/' }));

async function renderPrompt(): ReturnType<typeof renderWithLanTvs> {
  const view = await renderWithLanTvs(<TvSignInPrompt />);
  return view;
}

describe('TvSignInPrompt sign-in attempts', () => {
  it('opens the sign-in page only for the code the user checked', async () => {
    const tv = mockLan.addTv({ name: 'Living Room', userCode: 'OLDC-ODEX' });
    await renderPrompt();
    await askFor('Living Room');
    await updateTv(tv.id, { userCode: 'MKCB-YRWE' });

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-code-changed')).toHaveTextContent(
        'Living Room has a new code. Check that the TV shows it, then try again.',
      );
    });
    expect(screen.getByTestId('tv-sign-in-message')).toHaveTextContent(/the code MKCB-YRWE,/);
    expect(mockWebBrowser.opened).toEqual([]);

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(mockWebBrowser.opened).toEqual([SIGN_IN_URL]);
    });
    expect(screen.queryByTestId('tv-sign-in-code-changed')).toBeNull();
  });

  it('checks the TV every 3 seconds while waiting', async () => {
    const tv = mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    jest.useFakeTimers();
    try {
      await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
      await act(() => jest.advanceTimersByTimeAsync(0));
      expect(title()).toHaveTextContent('Signing in Living Room…');
      await updateTv(tv.id, { signedIn: true });

      await act(() => jest.advanceTimersByTimeAsync(2900));
      expect(title()).toHaveTextContent('Signing in Living Room…');

      await act(() => jest.advanceTimersByTimeAsync(100));
      await act(() => jest.advanceTimersByTimeAsync(10));
      expect(title()).toHaveTextContent('Living Room is signed in');
    } finally {
      jest.useRealTimers();
    }
  });

  it('confirms right away when the TV signed itself in meanwhile', async () => {
    const tv = mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    await updateTv(tv.id, { signedIn: true });

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(title()).toHaveTextContent('Living Room is signed in');
    });
    expect(mockWebBrowser.opened).toEqual([]);
    expect(screen.queryByTestId('tv-sign-in-code-changed')).toBeNull();
  });

  it('opens the page again on request', async () => {
    mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-start')).toHaveTextContent(
        'Open the sign-in page again',
      );
    });
    mockWebBrowser.close();

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(mockWebBrowser.opened).toEqual([SIGN_IN_URL, SIGN_IN_URL]);
    });
  });

  it('shows that it is checking the TV, until it answers', async () => {
    const tv = mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    await updateTv(tv.id, { answers: false });

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-start')).toHaveTextContent('Checking the TV…');
    });
    expect(screen.getByTestId('tv-sign-in-start')).toBeDisabled();
  });

  it("says so when the TV can't be reached for a code", async () => {
    const tv = mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    await updateTv(tv.id, { reachable: false });

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    expect(await screen.findByTestId('tv-sign-in-error', {}, { timeout: 3000 })).toHaveTextContent(
      "Couldn't get a sign-in code from Living Room. Try again.",
    );
    expect(mockWebBrowser.opened).toEqual([]);
  });

  it('logs a sign-in page that fails to open', async () => {
    const logError = jest.spyOn(logModule, 'logError').mockImplementation(() => undefined);
    const error = new Error('no browser');
    mockWebBrowser.openError = error;
    mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(logError).toHaveBeenCalledWith('[TV] Could not open the sign-in page:', error);
    });
    logError.mockRestore();
  });

  async function approveWhileWaiting(): Promise<void> {
    const tv = mockLan.addTv();
    const { client } = await renderPrompt();
    await askFor('Living Room');
    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
    await waitFor(() => {
      expect(mockWebBrowser.opened).toHaveLength(1);
    });

    await updateTv(tv.id, { signedIn: true });
    await act(() => client.invalidateQueries());

    await waitFor(() => {
      expect(title()).toHaveTextContent('Living Room is signed in');
    });
  }

  it('still confirms when the browser was already gone (iOS)', async () => {
    mockWebBrowser.dismissError = new Error('no browser open');

    await approveWhileWaiting();

    expect(mockWebBrowser.dismissals).toBe(1);
  });

  it("confirms without closing the browser on Android, where it can't be", async () => {
    jest.replaceProperty(Platform, 'OS', 'android');

    await approveWhileWaiting();

    expect(mockWebBrowser.dismissals).toBe(0);
  });

  async function startPendingCheck(from: 'ask' | 'waiting') {
    const tv = mockLan.addTv({ userCode: 'MKCB-YRWE' });
    await renderPrompt();
    await askFor('Living Room');
    if (from === 'waiting') {
      await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
      await waitFor(() => {
        expect(screen.getByTestId('tv-sign-in-start')).toHaveTextContent(
          'Open the sign-in page again',
        );
      });
    }
    const asked = tv.requests.length;
    await updateTv(tv.id, { holdReplies: true });
    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
    await waitFor(() => {
      expect(tv.requests.length).toBeGreaterThan(asked);
    });
    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-start')).toHaveTextContent('Checking the TV…');
    });
    return { tv, opened: mockWebBrowser.opened.length };
  }

  it.each([['ask'], ['waiting']] as const)(
    'a code that arrives after the sheet was dismissed from %s opens nothing',
    async (from) => {
      const { tv, opened } = await startPendingCheck(from);

      await fireEvent.press(screen.getByTestId('tv-sign-in-dismiss'));
      expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
      await releaseTv(tv.id);

      expect(mockWebBrowser.opened).toHaveLength(opened);
      expect(screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
    },
  );

  it('a code that arrives after the prompt unmounted (sign-out) opens nothing', async () => {
    const { tv, opened } = await startPendingCheck('ask');

    await screen.unmount();
    await releaseTv(tv.id);

    expect(mockWebBrowser.opened).toHaveLength(opened);
  });

  it('while waiting, a changed code opens nothing until the user has seen the new one', async () => {
    const tv = mockLan.addTv({ name: 'Living Room', userCode: 'OLDC-ODEX' });
    await renderPrompt();
    await askFor('Living Room');
    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-start')).toHaveTextContent(
        'Open the sign-in page again',
      );
    });
    expect(mockWebBrowser.opened).toEqual([OLD_SIGN_IN_URL]);
    await updateTv(tv.id, { userCode: 'MKCB-YRWE' });

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(screen.getByTestId('tv-sign-in-code-changed')).toHaveTextContent(
        'Living Room has a new code. Check that the TV shows it, then try again.',
      );
    });
    expect(title()).toHaveTextContent('Signing in Living Room…');
    expect(screen.getByTestId('tv-sign-in-message')).toHaveTextContent(
      /Approve the code MKCB-YRWE on the Floatplane page\./,
    );
    expect(mockWebBrowser.opened).toEqual([OLD_SIGN_IN_URL]);

    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));

    await waitFor(() => {
      expect(mockWebBrowser.opened).toEqual([OLD_SIGN_IN_URL, SIGN_IN_URL]);
    });
    expect(screen.queryByTestId('tv-sign-in-code-changed')).toBeNull();
  });

  it('keeps waiting when the TV disappears from the network while the page is open', async () => {
    const tv = mockLan.addTv();
    await renderPrompt();
    await askFor('Living Room');
    await fireEvent.press(screen.getByTestId('tv-sign-in-start'));
    await waitFor(() => {
      expect(mockWebBrowser.opened).toHaveLength(1);
    });

    // The TV goes away (the sheet keeps the code it was already asked about).
    await act(() => {
      mockLan.removeTv(tv.id);
    });

    expect(title()).toHaveTextContent('Signing in Living Room…');
    expect(screen.queryByTestId('tv-sign-in-sheet')).not.toBeNull();

    // It comes back at the same address (the TV app keeps its port), signed in: the sheet confirms.
    await act(() => {
      mockLan.addTv({ ...tv, signedIn: true });
    });
    await waitFor(
      () => {
        expect(title()).toHaveTextContent('Living Room is signed in');
      },
      { timeout: 6000 },
    );
  });
});
