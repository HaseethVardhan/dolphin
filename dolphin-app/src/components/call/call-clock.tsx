import { useEffect, useState } from 'react';

import { clockOf } from '@/lib/call/duration';

/** Counts the seconds since Dolphin picked up. */
export function useCallClock(startedAt: number | null): string {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [startedAt]);

  return clockOf(startedAt === null ? 0 : Math.max(0, now - startedAt) / 1_000);
}
