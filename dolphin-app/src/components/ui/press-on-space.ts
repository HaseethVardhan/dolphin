import { type KeyDownEvent, Platform } from 'react-native';

/** On the web, `Pressable` answers to Space only as a button. Switches and radios need it too. */
export function pressOnSpace(press: () => void) {
  return (
    Platform.OS === 'web' && {
      onKeyDown: (event: KeyDownEvent) => {
        const { key, repeat } = event.nativeEvent as unknown as KeyboardEvent;
        if (key !== ' ') return;
        // Or the page scrolls.
        event.preventDefault();
        if (!repeat) press();
      },
    }
  );
}
