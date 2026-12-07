/** A stand-in for expo-router's `useFocusEffect` (alias `@test/focus-effect`): runs when mounted. */
import { useEffect } from 'react';

export function useFocusEffectDouble(effect: () => void): void {
  useEffect(effect, [effect]);
}
