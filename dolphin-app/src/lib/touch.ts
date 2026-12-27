import { Platform } from 'react-native';

const matches = (query: string) =>
  Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia(query).matches;

/** A finger is the main way to point here, so nothing can wait to be hovered. */
export const HAS_TOUCH = Platform.OS !== 'web' || matches('(pointer: coarse)');

/** A browser on a computer. The apps are not told of the keys of a keyboard that is connected to a phone. */
export const HAS_KEYBOARD = matches('(hover: hover) and (pointer: fine)');
