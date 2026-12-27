import { useEffect } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useIsOnCall } from '@/providers/call-provider';
import { useNewsToSay } from '@/providers/chat-provider';

/** Tells screen readers what comes in the chat, on every screen. On a call Dolphin says it itself. */
export function Announcer() {
  const { id, words } = useNewsToSay(useIsOnCall());

  useEffect(() => {
    if (words && Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(words);
  }, [id, words]);

  // Browsers have nothing like that, only text that changes.
  return Platform.OS === 'web' ? (
    <View accessibilityLiveRegion="polite" className="sr-only">
      <Text key={id}>{words}</Text>
    </View>
  ) : null;
}
