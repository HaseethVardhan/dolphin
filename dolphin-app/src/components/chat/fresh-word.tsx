import { useContext, useState } from 'react';
import { Text as NativeText } from 'react-native';

import { RevealClock, WORD_FADE_MS } from '@/hooks/use-reveal';

/**
 * A word that fades in where it stands. Words inside a text cannot be animated on their own in the
 * apps, so each one works out how far it is whenever more words come.
 */
export function FreshWord({ children }: { children: string }) {
  const now = useContext(RevealClock);
  const [bornAt] = useState(() => Date.now());
  const age = Math.max(0, now - bornAt) / WORD_FADE_MS;

  return <NativeText style={{ opacity: Math.min(1, 0.15 + age * 0.85) }}>{children}</NativeText>;
}
