import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AuthButton, AuthField, AuthScreen } from '@/components/auth-form';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { AuthActionResult } from '@/lib/auth-errors';
import { validateEmail, validateNewPassword } from '@/lib/auth-validation';
import { useAuth } from '@/providers/auth-provider';

type Mode = 'signIn' | 'signUp' | 'forgotPassword';

const COPY: Record<Mode, { subtitle: string; submit: string }> = {
  signIn: { subtitle: 'Sign in to continue', submit: 'Sign In' },
  signUp: { subtitle: 'Create your account', submit: 'Sign Up' },
  forgotPassword: { subtitle: 'Reset your password', submit: 'Send Reset Link' },
};

export default function LoginScreen() {
  const theme = useTheme();
  const {
    isConfigured,
    configError,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    requestPasswordReset,
  } = useAuth();

  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [result, setResult] = useState<AuthActionResult>({ error: null });
  const [submitting, setSubmitting] = useState(false);

  const isDisabled = submitting || !isConfigured;

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setPassword('');
    setConfirmation('');
    setResult({ error: null });
  }

  async function run(action: () => Promise<AuthActionResult>) {
    setResult({ error: null });
    setSubmitting(true);

    const nextResult = await action();

    setSubmitting(false);
    if (nextResult.notice) {
      switchMode('signIn');
    }
    setResult(nextResult);
  }

  function handleSubmit() {
    if (isDisabled) {
      return;
    }

    const trimmedEmail = email.trim();
    const problem =
      validateEmail(trimmedEmail) ??
      (mode === 'signIn' && !password ? 'Enter your password.' : null) ??
      (mode === 'signUp' ? validateNewPassword(password, confirmation) : null);

    if (problem) {
      setResult({ error: problem });
      return;
    }

    run(() => {
      switch (mode) {
        case 'signIn':
          return signInWithEmail(trimmedEmail, password);
        case 'signUp':
          return signUpWithEmail(trimmedEmail, password);
        case 'forgotPassword':
          return requestPasswordReset(trimmedEmail);
      }
    });
  }

  return (
    <AuthScreen
      subtitle={COPY[mode].subtitle}
      error={result.error ?? configError}
      notice={result.notice}>
      {mode !== 'forgotPassword' ? (
        <>
          <AuthButton
            title="Continue with Google"
            variant="secondary"
            disabled={isDisabled}
            onPress={() => run(signInWithGoogle)}
          />
          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: theme.backgroundSelected }]} />
            <ThemedText type="small" themeColor="textSecondary">
              or
            </ThemedText>
            <View style={[styles.dividerLine, { backgroundColor: theme.backgroundSelected }]} />
          </View>
        </>
      ) : null}

      <AuthField
        autoComplete="email"
        editable={!submitting}
        keyboardType="email-address"
        onChangeText={setEmail}
        onSubmitEditing={handleSubmit}
        placeholder="Email"
        value={email}
      />

      {mode !== 'forgotPassword' ? (
        <AuthField
          autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
          editable={!submitting}
          onChangeText={setPassword}
          onSubmitEditing={handleSubmit}
          placeholder="Password"
          secureTextEntry
          value={password}
        />
      ) : null}

      {mode === 'signUp' ? (
        <AuthField
          autoComplete="new-password"
          editable={!submitting}
          onChangeText={setConfirmation}
          onSubmitEditing={handleSubmit}
          placeholder="Confirm password"
          secureTextEntry
          value={confirmation}
        />
      ) : null}

      <AuthButton
        title={COPY[mode].submit}
        busy={submitting}
        disabled={isDisabled}
        onPress={handleSubmit}
      />

      {mode === 'signIn' ? (
        <>
          <ModeLink
            label="Forgot password?"
            disabled={submitting}
            onPress={() => switchMode('forgotPassword')}
          />
          <ModeLink
            prompt="Don't have an account? "
            label="Sign Up"
            disabled={submitting}
            onPress={() => switchMode('signUp')}
          />
        </>
      ) : (
        <ModeLink
          prompt={mode === 'signUp' ? 'Already have an account? ' : undefined}
          label={mode === 'signUp' ? 'Sign In' : 'Back to sign in'}
          disabled={submitting}
          onPress={() => switchMode('signIn')}
        />
      )}
    </AuthScreen>
  );
}

interface ModeLinkProps {
  prompt?: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
}

function ModeLink({ prompt, label, disabled, onPress }: ModeLinkProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={styles.modeLink}>
      <ThemedText type="small" themeColor="textSecondary">
        {prompt}
        <ThemedText type="smallBold" style={styles.linkText}>
          {label}
        </ThemedText>
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  modeLink: {
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  linkText: {
    color: '#2563EB',
  },
});
