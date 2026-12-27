import { useEffect, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';

import type { CallPhase, CallSession } from '@/lib/call/session';

/** What Dolphin says is heard anyway, and a problem is a card that is read out by itself. */
const NEWS: Partial<Record<CallPhase, string>> = { reconnecting: 'Reconnecting', ended: 'Call ended' };

/** Tells those who cannot see the call what has become of it. */
export function CallNews({ session }: { session: CallSession }) {
  const { subscribe, getState } = session;
  const state = useSyncExternalStore(subscribe, getState, getState);
  const news = (state && !state.problem && NEWS[state.phase]) ?? '';

  useEffect(() => {
    if (news) AccessibilityInfo.announceForAccessibility(news);
  }, [news]);

  // Browsers have nothing like that, only text that changes. It has to be there before.
  if (Platform.OS !== 'web') return null;
  return (
    <View accessibilityLiveRegion="polite" className="sr-only">
      <Text>{news}</Text>
    </View>
  );
}
