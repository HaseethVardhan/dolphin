import { useLinkingURL } from 'expo-linking';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { AuthButton, AuthScreen } from '@/components/auth-form';
import type { AuthActionResult } from '@/lib/auth-errors';
import { completeAuthRedirect } from '@/lib/auth-redirect';
import { useAuth } from '@/providers/auth-provider';

export default function AuthCallbackScreen() {
  const url = useLinkingURL();
  const router = useRouter();
  const { session } = useAuth();
  const [result, setResult] = useState<AuthActionResult | null>(null);

  useEffect(() => {
    if (url) {
      completeAuthRedirect(url).then(setResult);
    }
  }, [url]);

  if (result?.error) {
    return (
      <AuthScreen subtitle="We could not use this link" error={result.error}>
        <AuthButton
          title={session ? 'Continue' : 'Back to sign in'}
          onPress={() => router.replace('/')}
        />
      </AuthScreen>
    );
  }

  if (result && session) {
    return <Redirect href="/" />;
  }

  return <AuthScreen subtitle="Checking your link…" />;
}
