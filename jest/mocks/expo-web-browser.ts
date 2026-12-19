/**
 * `expo-web-browser` recorder (registered with `jest.mock` in the suites' setup files): what the app
 * opened, whether it dismissed the browser, and failures to inject. Like on iOS, `openBrowserAsync`
 * resolves when the browser closes: `mockWebBrowser.close()` (the user) or `dismissBrowser()`.
 */
import { Platform } from 'react-native';

interface BrowserResult {
  type: 'cancel' | 'dismiss';
}

let pending: ((result: BrowserResult) => void) | null = null;

export const mockWebBrowser = {
  /** URLs opened, in order. */
  opened: [] as string[],
  dismissals: 0,
  /** The next `openBrowserAsync` rejects with this. */
  openError: null as Error | null,
  /** `dismissBrowser` rejects with this (iOS, with no browser open). */
  dismissError: null as Error | null,
  /** The user closes the browser. */
  close(): void {
    pending?.({ type: 'cancel' });
    pending = null;
  },
  reset(): void {
    mockWebBrowser.opened = [];
    mockWebBrowser.dismissals = 0;
    mockWebBrowser.openError = null;
    mockWebBrowser.dismissError = null;
    pending = null;
  },
};

export function openBrowserAsync(url: string): Promise<BrowserResult> {
  const error = mockWebBrowser.openError;
  if (error !== null) {
    mockWebBrowser.openError = null;
    return Promise.reject(error);
  }
  mockWebBrowser.opened.push(url);
  return new Promise((resolve) => {
    pending = resolve;
  });
}

/** Like the real module, Android has no `dismissBrowser`: the call returns `undefined`. */
export function dismissBrowser(): Promise<BrowserResult> | undefined {
  if (Platform.OS !== 'ios') {
    return undefined;
  }
  mockWebBrowser.dismissals += 1;
  if (mockWebBrowser.dismissError !== null) {
    return Promise.reject(mockWebBrowser.dismissError);
  }
  pending?.({ type: 'dismiss' });
  pending = null;
  return Promise.resolve({ type: 'dismiss' });
}
