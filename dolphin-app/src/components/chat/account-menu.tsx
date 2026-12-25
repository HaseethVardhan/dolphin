import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/icon';
import { Appear, Press, TravelDot } from '@/components/ui/motion';
import { cn, FOCUS_RING, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { Message } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

export function AccountMenu() {
  const insets = useSafeAreaInsets();
  const { user, signOut } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const email = user?.email ?? 'Your account';

  async function handleSignOut() {
    setError(null);
    setIsSigningOut(true);
    const result = await signOut();
    setIsSigningOut(false);
    setError(result.error);
  }

  return (
    <>
      <Press
        accessibilityLabel="Account"
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        hitSlop={4}
        onPress={() => setIsOpen(true)}
        className={cn('-mr-2 rounded-full', FOCUS_RING)}
        surfaceClassName={cn(
          'h-9 flex-row items-center gap-1.5 rounded-full pl-1.5 pr-2.5 web:hover:bg-accent',
          isOpen && 'bg-accent',
          HOVER,
        )}>
        <View className="size-6 items-center justify-center rounded-full bg-primary">
          <Text variant="initial" tone="onPrimary">
            {email.charAt(0).toUpperCase()}
          </Text>
        </View>
        <Text variant="small" tone="soft" className="hidden max-w-72 md:flex" numberOfLines={1}>
          {email}
        </Text>
        <Icon name="chevronDown" className="text-muted-foreground" />
      </Press>

      <Modal
        animationType="none"
        onRequestClose={() => setIsOpen(false)}
        statusBarTranslucent
        transparent
        visible={isOpen}>
        <Pressable
          accessibilityLabel="Close menu"
          onPress={() => setIsOpen(false)}
          className="absolute inset-0 web:cursor-default web:outline-none"
        />
        <View className="absolute" style={{ top: insets.top + 50, right: insets.right }}>
          <Appear
            isPopover
            className="mr-2 w-64 rounded-xl border border-border bg-card p-1 shadow-float md:mr-4">
            <View className="px-2.5 pb-2 pt-1.5">
              <Text variant="note" tone="muted">
                Signed in as
              </Text>
              <Text selectable variant="label" className="web:wrap-anywhere">
                {email}
              </Text>
            </View>
            <View className="-mx-1 h-px bg-border" />
            {error ? (
              <Text
                accessibilityRole="alert"
                variant="note"
                tone="destructive"
                className="px-2.5 pt-2">
                {error.title}. {error.advice}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: isSigningOut, disabled: isSigningOut }}
              disabled={isSigningOut}
              onPress={handleSignOut}
              className={cn(
                'mt-1 h-11 flex-row items-center gap-2 rounded-lg px-2.5 active:bg-accent web:h-9 web:hover:bg-accent',
                FOCUS_RING,
                HOVER,
              )}>
              {isSigningOut ? (
                <TravelDot />
              ) : (
                <Icon name="signOut" className="text-muted-foreground" />
              )}
              <Text variant="label">{isSigningOut ? 'Signing out…' : 'Sign out'}</Text>
            </Pressable>
          </Appear>
        </View>
      </Modal>
    </>
  );
}
