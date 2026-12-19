import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** Whether the app is in the foreground (updates as it moves to and from the background). */
export function useAppIsActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
    });
    return () => {
      subscription.remove();
    };
  }, []);
  return active;
}
