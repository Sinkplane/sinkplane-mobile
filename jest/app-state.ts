/** Captures AppState listeners (alias `@test/app-state`) so a test moves the app to the background and back. */
import { act } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

/** Drives the app state to `state` (all registered listeners); `listeners` counts them. */
export interface AppStateDriver {
  (state: AppStateStatus): Promise<void>;
  /** Listeners still subscribed (a hook unsubscribes when it unmounts). */
  readonly listeners: readonly ((state: AppStateStatus) => void)[];
}

export function driveAppState(): AppStateDriver {
  let listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener);
    return {
      remove: () => {
        listeners = listeners.filter((other) => other !== listener);
      },
    };
  });
  const drive = ((state: AppStateStatus) =>
    act(() => {
      for (const listener of listeners) {
        listener(state);
      }
    })) as AppStateDriver;
  Object.defineProperty(drive, 'listeners', {
    get: () => listeners,
  });
  return drive;
}
