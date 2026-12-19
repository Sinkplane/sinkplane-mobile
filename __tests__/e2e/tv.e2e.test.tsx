/**
 * E2E: Sinkplane TV on the same Wi-Fi network (a fake network of TVs, `rt.lan`). A signed-out TV
 * gets a sign-in prompt: the user approves the code it shows on Floatplane's device sign-in page
 * (opened in the in-app browser, `rt.webBrowser`) and the TV signs itself in. A long press on a
 * list item offers "Play on <TV>" for each signed-in TV.
 */
import { loadRuntime, type Runtime } from './helpers/runtime';
import { FIXED_NOW } from '@test/fixtures';

import { firstTechVideo, POST_ID } from './helpers/video-page';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const SIGN_IN_URL = 'https://auth.floatplane.com/realms/floatplane/device?user_code=MKCB-YRWE';
const ITEM = `video-list-item-${POST_ID}`;
const promptTitle = () => rt.screen.getByTestId('tv-sign-in-title');

async function openApp(): Promise<void> {
  rt.notifications.mockNotifications.promptAnswer = 'denied';
  rt.seedSession();
  await rt.renderApp();
  await rt.until(() => rt.inTab('index').getByTestId(ITEM));
}

async function untilAsked(name: string): Promise<void> {
  await rt.until(() => {
    expect(promptTitle()).toHaveTextContent(`Sign in to ${name}?`);
  });
}

async function longPressItem(): Promise<void> {
  await rt.fireEvent(rt.inTab('index').getByTestId(ITEM), 'longPress');
  await rt.until(() => {
    expect(rt.screen.getByTestId('download-actions-title')).toHaveTextContent(
      'Main Channel Video 01',
    );
  });
}

describe('a signed-out TV on the network', () => {
  it('is offered a sign-in; approving its code on Floatplane signs it in', async () => {
    const tv = rt.lan.addTv({ name: 'Living Room', userCode: 'MKCB-YRWE' });
    await openApp();
    await untilAsked('Living Room');
    expect(rt.screen.getByTestId('tv-sign-in-message')).toHaveTextContent(
      /Check that it shows the code MKCB-YRWE/,
    );

    await rt.fireEvent.press(rt.screen.getByTestId('tv-sign-in-start'));
    await rt.until(() => {
      expect(rt.webBrowser.opened).toEqual([SIGN_IN_URL]);
    });
    expect(promptTitle()).toHaveTextContent('Signing in Living Room…');

    // Approved on the page: the TV's own device flow completes.
    rt.lan.update(tv.id, { signedIn: true });
    await rt.until(() => {
      expect(promptTitle()).toHaveTextContent('Living Room is signed in');
    });
    expect(rt.webBrowser.dismissals).toBe(1);

    await rt.fireEvent.press(rt.screen.getByTestId('tv-sign-in-done'));
    expect(rt.screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
    // Nothing secret crossed the network: only status requests.
    expect(tv.requests.every((line) => line === '{"v":1,"type":"status"}')).toBe(true);
  });

  it('is not asked about again after Not now, until the next launch', async () => {
    rt.lan.addTv({ name: 'Living Room' });
    await openApp();
    await untilAsked('Living Room');

    await rt.fireEvent.press(rt.screen.getByTestId('tv-sign-in-dismiss'));
    await rt.advanceTime(60_000);

    expect(rt.screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
  });

  it('is not asked about before the offline setup is done', async () => {
    rt.lan.addTv({ name: 'Living Room' });
    rt.seedOfflinePreferences(null);
    rt.seedSession();
    await rt.renderApp();
    await rt.until(() => rt.screen.getByTestId('offline-setup'));
    await rt.advanceTime(1000);

    expect(rt.screen.queryByTestId('tv-sign-in-sheet')).toBeNull();
    // Not even scanning yet: iOS would put its local network prompt over the wizard.
    expect(rt.lan.activeScans).toBe(0);
  });
});

describe('the TV scan', () => {
  it('runs while signed in, for _sinkplane._tcp, and stops at sign-out', async () => {
    await openApp();
    expect(rt.lan.activeScans).toBe(1);
    expect(rt.lan.lastScan).toEqual({ type: 'sinkplane', protocol: 'tcp' });

    await rt.selectTab('settings');
    await rt.fireEvent.press(rt.inTab('settings').getByText('Sign Out'));
    await rt.until(() => rt.screen.getByText('Sign in to Floatplane'));

    expect(rt.lan.activeScans).toBe(0);
  });

  it("doesn't run on the sign-in screen", async () => {
    await rt.renderApp();
    await rt.until(() => rt.screen.getByText('Sign in to Floatplane'));

    expect(rt.lan.activeScans).toBe(0);
  });

  it('picks up a TV that comes onto the network after launch, and forgets one that leaves', async () => {
    await openApp();

    // A TV joins the Wi-Fi after the app was already running.
    rt.lan.addTv({ id: 'tv-late', name: 'Living Room', signedIn: true });
    await rt.advanceTime(100);
    await longPressItem();
    await rt.until(() => {
      expect(rt.screen.getByTestId('tv-play-tv-late')).toHaveTextContent('Play on Living Room');
    });

    // It leaves again: the offer is gone from a freshly opened sheet.
    rt.lan.removeTv('tv-late');
    await rt.fireEvent.press(rt.screen.getByTestId('download-action-close'));
    await rt.until(() => {
      expect(rt.screen.queryByTestId('download-actions-title')).toBeNull();
    });
    await longPressItem();
    await rt.advanceTime(100);

    expect(rt.screen.queryByTestId(/^tv-play-/)).toBeNull();
  });
});

describe('long press: play on a TV', () => {
  it('offers each signed-in TV; pressing one plays the video there and closes the menu', async () => {
    const tv = rt.lan.addTv({ id: 'tv-1', name: 'Living Room', signedIn: true });
    rt.lan.addTv({ id: 'tv-2', name: 'Bedroom', signedIn: false });
    await openApp();
    await untilAsked('Bedroom');
    await rt.fireEvent.press(rt.screen.getByTestId('tv-sign-in-dismiss'));

    await longPressItem();
    await rt.until(() => {
      expect(rt.screen.getByTestId('tv-play-tv-1')).toHaveTextContent('Play on Living Room');
    });
    expect(rt.screen.queryByTestId('tv-play-tv-2')).toBeNull();

    await rt.fireEvent.press(rt.screen.getByTestId('tv-play-tv-1'));

    await rt.until(() => {
      expect(tv.plays).toEqual([POST_ID]);
    });
    await rt.until(() => {
      expect(rt.screen.queryByTestId('download-actions-title')).toBeNull();
    });
  });

  it('says so when the TV is no longer reachable', async () => {
    const tv = rt.lan.addTv({ id: 'tv-1', name: 'Living Room', signedIn: true });
    await openApp();
    await longPressItem();
    await rt.until(() => rt.screen.getByTestId('tv-play-tv-1'));
    rt.lan.update(tv.id, { reachable: false });

    await rt.fireEvent.press(rt.screen.getByTestId('tv-play-tv-1'));

    await rt.until(() => {
      expect(rt.screen.getByTestId('tv-play-error')).toHaveTextContent(
        "Couldn't reach Living Room. Make sure Sinkplane is open on it.",
      );
    });
    expect(rt.screen.getByTestId('download-actions-title')).toBeTruthy();
  });

  it('is offered from History too', async () => {
    rt.lan.addTv({ id: 'tv-1', name: 'Living Room', signedIn: true });
    rt.api.seedHistoryEntry(firstTechVideo(rt), 10, FIXED_NOW.toISOString());
    await openApp();
    await rt.selectTab('history');
    await rt.until(() => rt.inTab('history').getByTestId(ITEM));

    await rt.fireEvent(rt.inTab('history').getByTestId(ITEM), 'longPress');

    await rt.until(() => {
      expect(rt.screen.getByTestId('tv-play-tv-1')).toHaveTextContent('Play on Living Room');
    });
  });

  it('lists only the download actions without a TV', async () => {
    await openApp();

    await longPressItem();
    await rt.advanceTime(100);

    expect(rt.screen.queryByTestId(/^tv-play-/)).toBeNull();
    expect(rt.screen.getByTestId('download-action-download')).toBeTruthy();
  });
});
