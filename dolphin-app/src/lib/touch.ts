import { Platform } from 'react-native';

/** A finger is the main way to point here, so nothing can wait to be hovered. */
export const HAS_TOUCH =
  Platform.OS !== 'web' ||
  (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
