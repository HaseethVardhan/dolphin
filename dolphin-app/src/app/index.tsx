import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AuthButton } from '@/components/auth-form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/providers/auth-provider';

export default function HomeScreen() {
  const { user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut() {
    setError(null);
    setSigningOut(true);
    try {
      const result = await signOut();
      if (result.error) {
        setError(result.error);
      }
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <View style={styles.content}>
        <ThemedText type="subtitle">Dolphin</ThemedText>
        <ThemedText themeColor="textSecondary">
          Signed in as {user?.email ?? 'authenticated user'}
        </ThemedText>

        {error ? (
          <ThemedText type="small" style={styles.errorText}>
            {error}
          </ThemedText>
        ) : null}

        <View style={styles.signOut}>
          <AuthButton
            title="Sign Out"
            variant="secondary"
            busy={signingOut}
            onPress={handleSignOut}
          />
        </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  content: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    alignItems: 'center',
    gap: Spacing.three,
  },
  errorText: {
    color: '#8C1D18',
    textAlign: 'center',
  },
  signOut: {
    minWidth: 160,
    marginTop: Spacing.two,
  },
});
