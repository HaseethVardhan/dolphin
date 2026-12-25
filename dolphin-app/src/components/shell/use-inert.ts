import { type ComponentRef, useEffect, useRef } from 'react';
import { Platform, type View } from 'react-native';

/** Takes what is out of sight out of reach of the keyboard and screen readers too. */
export function useInert(isInert: boolean) {
  const ref = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      (ref.current as unknown as HTMLElement | null)?.toggleAttribute('inert', isInert);
    }
  }, [isInert]);

  return {
    ref,
    accessibilityElementsHidden: isInert,
    importantForAccessibility: isInert ? ('no-hide-descendants' as const) : ('auto' as const),
    pointerEvents: isInert ? ('none' as const) : ('auto' as const),
  };
}
