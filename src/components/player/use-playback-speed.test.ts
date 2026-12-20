import { act, renderHook, waitFor } from '@testing-library/react-native';
import { getItemAsync, items as secureStore } from '@test/mocks/expo-secure-store';

import { useSavedPlaybackRate } from '@/components/player/use-playback-speed';

/** Makes the next secure store read settle only when the test says so. */
function deferRead() {
  let settle: ((value: string | null) => void) | undefined;
  let fail: ((error: Error) => void) | undefined;
  getItemAsync.mockImplementationOnce(
    () =>
      new Promise<string | null>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      }),
  );
  return {
    settle: (value: string | null) => {
      settle?.(value);
    },
    fail: (error: Error) => {
      fail?.(error);
    },
  };
}

describe('useSavedPlaybackRate', () => {
  it('is null while the saved speed is read, then 1 when none was picked', async () => {
    const read = deferRead();
    const { result } = await renderHook(() => useSavedPlaybackRate());
    expect(result.current).toBeNull();
    await act(() => {
      read.settle(null);
    });
    expect(result.current).toBe(1);
  });

  it('reads the speed picked in the speed menu from its key', async () => {
    secureStore.set('playbackSpeed', JSON.stringify(1.5));
    const { result } = await renderHook(() => useSavedPlaybackRate());
    await waitFor(() => {
      expect(result.current).toBe(1.5);
    });
    expect(getItemAsync).toHaveBeenCalledWith('playbackSpeed');
  });

  it.each(['abc', '0', '-2', 'Infinity', ''])(
    'is 1 for the unusable saved value %j',
    async (value) => {
      const read = deferRead();
      const { result } = await renderHook(() => useSavedPlaybackRate());
      await act(() => {
        read.settle(value);
      });
      expect(result.current).toBe(1);
    },
  );

  it('is 1 when the read fails (a locked keychain)', async () => {
    const read = deferRead();
    const { result } = await renderHook(() => useSavedPlaybackRate());
    await act(() => {
      read.fail(new Error('locked'));
    });
    expect(result.current).toBe(1);
  });

  it('does not update after unmounting', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation();
    const read = deferRead();
    const { result, unmount } = await renderHook(() => useSavedPlaybackRate());
    await unmount();
    await act(() => {
      read.settle('2');
    });
    expect(result.current).toBeNull();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
