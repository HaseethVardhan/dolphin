import type { Metadata } from 'expo-router/server';
import { useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';

import { AuthScreen } from '@/components/auth-screen';
import { PageTitle } from '@/components/page-title';
import { Button, TextLink } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Text } from '@/components/ui/text';
import { type FieldErrors, PASSWORD_HINT, validateNewPassword } from '@/lib/auth-validation';
import type { Message } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

export function generateMetadata(): Metadata {
  return { title: 'Choose a new password · Dolphin', robots: { index: false } };
}

export default function ResetPasswordScreen() {
  const { updatePassword, signOut } = useAuth();
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmationRef = useRef<TextInputInstance>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<Message | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    if (submitting) {
      return;
    }

    const problems = validateNewPassword(password, confirmation);
    setFieldErrors(problems);
    if (problems.password) {
      passwordRef.current?.focus();
      return;
    }
    if (problems.confirmation) {
      confirmationRef.current?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);
    const result = await updatePassword(password);
    setSubmitting(false);
    setError(result.error);
  }

  return (
    <AuthScreen
      title="Choose a new password"
      detail={
        <>
          <Text tone="soft">Then you can carry on.</Text>
          <TextLink title="Sign out" disabled={submitting} onPress={() => void signOut()} />
        </>
      }
      error={error}>
      <PageTitle>Choose a new password · Dolphin</PageTitle>
      <Field
        ref={passwordRef}
        autoComplete="new-password"
        editable={!submitting}
        error={fieldErrors.password}
        hint={PASSWORD_HINT}
        label="New password"
        onChangeText={(value) => {
          setPassword(value);
          setFieldErrors({});
        }}
        onSubmitEditing={handleSubmit}
        secureTextEntry
        value={password}
      />
      <Field
        ref={confirmationRef}
        autoComplete="new-password"
        editable={!submitting}
        error={fieldErrors.confirmation}
        label="Confirm password"
        onChangeText={(value) => {
          setConfirmation(value);
          setFieldErrors({});
        }}
        onSubmitEditing={handleSubmit}
        secureTextEntry
        value={confirmation}
      />
      <Button
        title="Save password"
        busyTitle={submitting ? 'Saving…' : undefined}
        variant="primary"
        size="field"
        onPress={handleSubmit}
      />
    </AuthScreen>
  );
}
