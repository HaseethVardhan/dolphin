import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-provider';

export default function LoginScreen() {
  const theme = useTheme();
  const { isConfigured, configError, signInWithEmail, signUpWithEmail, signInWithGoogle } =
    useAuth();

  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isDisabled = submitting || !isConfigured;

  async function handleEmailSubmit() {
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const result =
        mode === 'signIn'
          ? await signInWithEmail(trimmedEmail, password)
          : await signUpWithEmail(trimmedEmail, password);

      if (result.error) {
        setError(result.error);
        return;
      }

      if (result.requiresEmailConfirmation) {
        setNotice(
          'Account created. Check your email to confirm your account before signing in.',
        );
        setMode('signIn');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const result = await signInWithGoogle();
      if (result.error) {
        setError(result.error);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <ThemedText type="subtitle" style={styles.title}>
              Dolphin
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              {mode === 'signIn'
                ? 'Sign in to continue'
                : 'Create your account'}
            </ThemedText>

            {configError ? (
              <View style={[styles.messageBox, styles.warningBox]}>
                <ThemedText type="small" style={styles.warningText}>
                  {configError}
                </ThemedText>
              </View>
            ) : null}

            {error ? (
              <View style={[styles.messageBox, styles.errorBox]}>
                <ThemedText type="small" style={styles.errorText}>
                  {error}
                </ThemedText>
              </View>
            ) : null}

            {notice ? (
              <View style={[styles.messageBox, styles.noticeBox]}>
                <ThemedText type="small" style={styles.noticeText}>
                  {notice}
                </ThemedText>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={isDisabled}
              onPress={handleGoogleSignIn}
              style={({ pressed }) => [
                styles.button,
                styles.googleButton,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.backgroundSelected,
                },
                (pressed || isDisabled) && styles.disabled,
              ]}>
              <ThemedText type="smallBold">Continue with Google</ThemedText>
            </Pressable>

            <View style={styles.dividerRow}>
              <View
                style={[styles.dividerLine, { backgroundColor: theme.backgroundSelected }]}
              />
              <ThemedText type="small" themeColor="textSecondary">
                or
              </ThemedText>
              <View
                style={[styles.dividerLine, { backgroundColor: theme.backgroundSelected }]}
              />
            </View>

            <TextInput
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              editable={!submitting}
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.input,
                {
                  color: theme.text,
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.backgroundSelected,
                },
              ]}
              value={email}
            />

            <TextInput
              autoCapitalize="none"
              autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
              editable={!submitting}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={theme.textSecondary}
              secureTextEntry
              style={[
                styles.input,
                {
                  color: theme.text,
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.backgroundSelected,
                },
              ]}
              value={password}
            />

            <Pressable
              accessibilityRole="button"
              disabled={isDisabled}
              onPress={handleEmailSubmit}
              style={({ pressed }) => [
                styles.button,
                styles.primaryButton,
                (pressed || isDisabled) && styles.disabled,
              ]}>
              {submitting ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <ThemedText type="smallBold" style={styles.primaryButtonText}>
                  {mode === 'signIn' ? 'Sign In' : 'Sign Up'}
                </ThemedText>
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={submitting}
              onPress={() => {
                setError(null);
                setNotice(null);
                setMode(mode === 'signIn' ? 'signUp' : 'signIn');
              }}
              style={styles.switchModeButton}>
              <ThemedText type="small" themeColor="textSecondary">
                {mode === 'signIn'
                  ? "Don't have an account? "
                  : 'Already have an account? '}
                <ThemedText type="smallBold" style={styles.linkText}>
                  {mode === 'signIn' ? 'Sign Up' : 'Sign In'}
                </ThemedText>
              </ThemedText>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    gap: Spacing.three,
  },
  title: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  messageBox: {
    padding: Spacing.three,
    borderRadius: 10,
    borderWidth: 1,
  },
  warningBox: {
    backgroundColor: '#FFF8E6',
    borderColor: '#F5C451',
  },
  warningText: {
    color: '#7A5200',
  },
  errorBox: {
    backgroundColor: '#FEECEC',
    borderColor: '#F09494',
  },
  errorText: {
    color: '#8C1D18',
  },
  noticeBox: {
    backgroundColor: '#EAF5EE',
    borderColor: '#7CC49A',
  },
  noticeText: {
    color: '#175933',
  },
  googleButton: {
    borderWidth: 1,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginVertical: Spacing.one,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  button: {
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButton: {
    backgroundColor: '#2563EB',
  },
  primaryButtonText: {
    color: '#ffffff',
  },
  switchModeButton: {
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  linkText: {
    color: '#2563EB',
  },
  disabled: {
    opacity: 0.6,
  },
});
