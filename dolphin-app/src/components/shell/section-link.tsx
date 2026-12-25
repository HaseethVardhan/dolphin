import { useRouter } from 'expo-router';
import { type ComponentProps, useCallback } from 'react';
import { type GestureResponderEvent, Platform } from 'react-native';

import type { Section } from '@/components/shell/sections';
import { Press } from '@/components/ui/motion';

interface SectionLinkProps extends Omit<
  ComponentProps<typeof Press>,
  'accessibilityRole' | 'onPress'
> {
  href: Section['href'] | '/settings';
  isCurrent: boolean;
  onNavigate?: () => void;
}

/** A real link on the web, so it can open in a new tab, that otherwise changes screens in place. */
export function SectionLink({ href, isCurrent, onNavigate, ...props }: SectionLinkProps) {
  const router = useRouter();

  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (Platform.OS === 'web') {
        const { metaKey, ctrlKey, shiftKey } = event as unknown as MouseEvent;
        // The browser opens a new tab or window by itself.
        if (metaKey || ctrlKey || shiftKey) return;
        event.preventDefault();
      }
      router.navigate(href);
      onNavigate?.();
    },
    [href, onNavigate, router],
  );

  return (
    <Press
      {...props}
      {...(Platform.OS === 'web' && { href })}
      accessibilityRole="link"
      aria-current={isCurrent ? 'page' : undefined}
      onPress={handlePress}
    />
  );
}
