import LogOut from 'lucide-react-native/icons/log-out';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-provider';

export function AccountMenu({ top, right }: { top: number; right: number }) {
  const theme = useTheme();
  const { user, signOut } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      <Pressable
        accessibilityLabel="Account"
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        hitSlop={6}
        onPress={() => setIsOpen(true)}
        style={({ pressed, hovered }) => [
          styles.avatar,
          {
            backgroundColor:
              pressed || hovered ? theme.backgroundSelected : theme.backgroundElement,
          },
        ]}>
        <ThemedText type="small">{email.charAt(0).toUpperCase()}</ThemedText>
      </Pressable>

      <Modal
        animationType="fade"
        onRequestClose={() => setIsOpen(false)}
        statusBarTranslucent
        transparent
        visible={isOpen}>
        <Pressable
          accessibilityLabel="Close menu"
          onPress={() => setIsOpen(false)}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.menu,
            {
              top,
              right,
              backgroundColor: theme.background,
              borderColor: theme.line,
            },
          ]}>
          <ThemedText type="smallRegular" themeColor="textSecondary" style={styles.email}>
            {email}
          </ThemedText>
          {error ? (
            <ThemedText
              accessibilityRole="alert"
              type="smallRegular"
              themeColor="negative"
              style={styles.email}>
              {error}
            </ThemedText>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={isSigningOut}
            onPress={handleSignOut}
            style={({ pressed, hovered }) => [
              styles.item,
              (pressed || hovered) && {
                backgroundColor: theme.backgroundElement,
              },
            ]}>
            {isSigningOut ? (
              <ActivityIndicator color={theme.textSecondary} size="small" />
            ) : (
              <LogOut color={theme.textSecondary} size={18} strokeWidth={1.75} />
            )}
            <ThemedText type="small">Sign out</ThemedText>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menu: {
    position: 'absolute',
    minWidth: 220,
    maxWidth: 300,
    padding: 6,
    borderRadius: 18,
    borderWidth: 1,
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.12)',
  },
  email: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  item: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
  },
});
