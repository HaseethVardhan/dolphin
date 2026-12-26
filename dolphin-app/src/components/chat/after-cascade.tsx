import { createContext, type ReactNode, useContext, useState } from 'react';

import { FadeIn } from '@/components/chat/fade-in';
import type { Cascade } from '@/lib/chat/cascade';

/** The bubbles of one reply, and when each may be seen. */
export const CascadeContext = createContext<Cascade | null>(null);

/** Waits until the bubbles before it are there. */
export function AfterCascade({ pause = 0, children }: { pause?: number; children: ReactNode }) {
  const cascade = useContext(CascadeContext);
  const [delay] = useState(() => (cascade?.rest(Date.now()) ?? 0) + pause);
  return <FadeIn delay={delay}>{children}</FadeIn>;
}
