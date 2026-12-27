import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState } from 'react-native';

/** Runs when the app or the tab comes back to this screen. What it shows can be hours old by then. */
export function useOnReturn(run: () => void): void {
  useFocusEffect(
    useCallback(() => {
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') run();
      });
      return () => appState.remove();
    }, [run]),
  );
}
