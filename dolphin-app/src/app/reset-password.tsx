import { useState } from 'react';

import { AuthButton, AuthField, AuthScreen } from '@/components/auth-form';
import { validateNewPassword } from '@/lib/auth-validation';
import { useAuth } from '@/providers/auth-provider';

export default function ResetPasswordScreen() {
  const { updatePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    if (submitting) {
      return;
    }

    const problem = validateNewPassword(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }

    setError(null);
    setSubmitting(true);
    const result = await updatePassword(password);
    setSubmitting(false);
    setError(result.error);
  }

  return (
    <AuthScreen subtitle="Choose a new password" error={error}>
      <AuthField
        autoComplete="new-password"
        editable={!submitting}
        onChangeText={setPassword}
        onSubmitEditing={handleSubmit}
        placeholder="New password"
        secureTextEntry
        value={password}
      />
      <AuthField
        autoComplete="new-password"
        editable={!submitting}
        onChangeText={setConfirmation}
        onSubmitEditing={handleSubmit}
        placeholder="Confirm password"
        secureTextEntry
        value={confirmation}
      />
      <AuthButton title="Save Password" busy={submitting} onPress={handleSubmit} />
    </AuthScreen>
  );
}
