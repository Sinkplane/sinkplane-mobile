import { AppState } from 'react-native';
import { renderHook } from '@testing-library/react-native';

import { useAppIsActive } from '@/hooks/use-app-is-active';
import { driveAppState } from '@test/app-state';

describe('useAppIsActive', () => {
  it('follows the app to the background and back', async () => {
    const setAppState = driveAppState();
    const { result } = await renderHook(() => useAppIsActive());
    expect(result.current).toBe(true);

    await setAppState('background');
    expect(result.current).toBe(false);

    await setAppState('active');
    expect(result.current).toBe(true);

    await setAppState('inactive');
    expect(result.current).toBe(false);
  });

  it('starts inactive when the app launches in the background', async () => {
    driveAppState();
    // React Native's Jest setup mocks `currentState`; give it the launch state for this test.
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState');
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    try {
      const { result } = await renderHook(() => useAppIsActive());

      expect(result.current).toBe(false);
    } finally {
      if (original !== undefined) {
        Object.defineProperty(AppState, 'currentState', original);
      }
    }
  });

  it('stops listening once unmounted', async () => {
    const setAppState = driveAppState();
    const { result, unmount } = await renderHook(() => useAppIsActive());
    expect(setAppState.listeners).toHaveLength(1);
    await unmount();
    expect(setAppState.listeners).toHaveLength(0);

    await setAppState('background');

    expect(result.current).toBe(true);
  });
});
