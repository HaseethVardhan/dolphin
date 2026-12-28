import { useLocalSearchParams } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, type TextInputInstance } from 'react-native';

import { AuthScreen } from '@/components/auth-screen';
import { GoogleLogo } from '@/components/google-logo';
import { PageTitle } from '@/components/page-title';
import { Button, TextLink } from '@/components/ui/button';
import { Divider } from '@/components/ui/divider';
import { Field } from '@/components/ui/field';
import { Text } from '@/components/ui/text';
import { AgreementNote } from '@/components/welcome/agreement-note';
import type { AuthActionResult } from '@/lib/auth-errors';
import {
  type FieldErrors,
  PASSWORD_HINT,
  validateEmail,
  validateNewPassword,
} from '@/lib/auth-validation';
import { takeFarewell } from '@/lib/farewell';
import { useAuth } from '@/providers/auth-provider';

type Mode = 'signIn' | 'signUp' | 'forgotPassword';
type Method = 'email' | 'google';

const COPY: Record<Mode, { title: string; submit: string; busy: string }> = {
  signIn: {
    title: 'Sign in to Dolphin',
    submit: 'Sign in',
    busy: 'Signing in…',
  },
  signUp: {
    title: 'Create your account',
    submit: 'Create account',
    busy: 'Creating account…',
  },
  forgotPassword: {
    title: 'Reset your password',
    submit: 'Send reset link',
    busy: 'Sending link…',
  },
};

export function generateMetadata(): Metadata {
  return { title: 'Sign in to Dolphin' };
}

export default function LoginScreen() {
  const {
    isConfigured,
    configError,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    requestPasswordReset,
  } = useAuth();

  const params = useLocalSearchParams<{ mode?: string }>();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmationRef = useRef<TextInputInstance>(null);
  const [mode, setMode] = useState<Mode>(params.mode === 'sign-up' ? 'signUp' : 'signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [result, setResult] = useState<AuthActionResult>(() => ({ error: null, notice: takeFarewell() }));
  const [submitting, setSubmitting] = useState<Method | null>(null);

  const { title, submit, busy } = COPY[mode];
  const isDisabled = submitting !== null || !isConfigured;

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setPassword('');
    setConfirmation('');
    setFieldErrors({});
    setResult({ error: null });
  }

  // On Android going back would leave the app from here.
  useEffect(() => {
    if (Platform.OS !== 'android' || mode === 'signIn') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (submitting === null) switchMode('signIn');
      return true;
    });
    return () => back.remove();
  });

  // Going back from Google shows the page as it was left.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const comeBack = ({ persisted }: PageTransitionEvent) => {
      if (persisted) setSubmitting(null);
    };
    window.addEventListener('pageshow', comeBack);
    return () => window.removeEventListener('pageshow', comeBack);
  }, []);

  async function run(method: Method, action: () => Promise<AuthActionResult>) {
    setFieldErrors({});
    setResult({ error: null });
    setSubmitting(method);

    const nextResult = await action();

    setSubmitting(null);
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
    const problems: FieldErrors = {
      ...validateEmail(trimmedEmail),
      ...(mode === 'signIn' && !password && { password: 'Enter your password.' }),
      ...(mode === 'signUp' && validateNewPassword(password, confirmation)),
    };
    const invalidField = problems.email
      ? emailRef
      : problems.password
        ? passwordRef
        : problems.confirmation
          ? confirmationRef
          : null;

    if (invalidField) {
      setFieldErrors(problems);
      invalidField.current?.focus();
      return;
    }

    run('email', () => {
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

  function edit(setValue: (value: string) => void, field: keyof FieldErrors) {
    return (value: string) => {
      setValue(value);
      setFieldErrors((errors) => ({ ...errors, [field]: undefined }));
    };
  }

  return (
    <AuthScreen
      title={title}
      detail={
        <>
          {mode !== 'forgotPassword' ? (
            <Text tone="soft">
              {mode === 'signIn' ? 'New here?' : 'Already have an account?'}
            </Text>
          ) : null}
          <TextLink
            title={
              mode === 'signIn'
                ? 'Create an account'
                : mode === 'signUp'
                  ? 'Sign in'
                  : 'Back to sign in'
            }
            disabled={submitting !== null}
            onPress={() => switchMode(mode === 'signIn' ? 'signUp' : 'signIn')}
          />
        </>
      }
      error={result.error ?? configError}
      notice={result.notice}>
      <PageTitle>{mode === 'signIn' ? title : `${title} · Dolphin`}</PageTitle>
      {mode !== 'forgotPassword' ? (
        <>
          <Button
            title="Continue with Google"
            busyTitle={submitting === 'google' ? 'Opening Google…' : undefined}
            size="field"
            leading={<GoogleLogo />}
            disabled={isDisabled}
            onPress={() => run('google', signInWithGoogle)}
          />
          <Divider label="or" />
        </>
      ) : null}

      <Field
        ref={emailRef}
        autoComplete="email"
        editable={!submitting}
        error={fieldErrors.email}
        keyboardType="email-address"
        label="Email"
        onChangeText={edit(setEmail, 'email')}
        onSubmitEditing={handleSubmit}
        placeholder="name@example.com"
        value={email}
      />

      {mode !== 'forgotPassword' ? (
        <Field
          key={mode}
          ref={passwordRef}
          autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
          editable={!submitting}
          error={fieldErrors.password}
          hint={mode === 'signUp' ? PASSWORD_HINT : undefined}
          label="Password"
          labelAction={
            mode === 'signIn' ? (
              <TextLink
                title="Forgot password?"
                disabled={submitting !== null}
                onPress={() => switchMode('forgotPassword')}
              />
            ) : null
          }
          onChangeText={edit(setPassword, 'password')}
          onSubmitEditing={handleSubmit}
          secureTextEntry
          value={password}
        />
      ) : null}

      {mode === 'signUp' ? (
        <Field
          ref={confirmationRef}
          autoComplete="new-password"
          editable={!submitting}
          error={fieldErrors.confirmation}
          label="Confirm password"
          onChangeText={edit(setConfirmation, 'confirmation')}
          onSubmitEditing={handleSubmit}
          secureTextEntry
          value={confirmation}
        />
      ) : null}

      <Button
        title={submit}
        busyTitle={submitting === 'email' ? busy : undefined}
        variant="primary"
        size="field"
        disabled={isDisabled}
        onPress={handleSubmit}
      />
      {mode === 'signUp' ? <AgreementNote /> : null}
    </AuthScreen>
  );
}
