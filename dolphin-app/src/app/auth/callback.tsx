import { useLinkingURL } from 'expo-linking';
import { Redirect, useRouter } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useEffect, useState } from 'react';

import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/ui/button';
import type { AuthActionResult } from '@/lib/auth-errors';
import { completeAuthRedirect } from '@/lib/auth-redirect';
import { useAuth } from '@/providers/auth-provider';

export function generateMetadata(): Metadata {
  return { title: 'Checking your link · Dolphin', robots: { index: false } };
}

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
      <AuthScreen
        title="This link did not work"
        detail="Here is why."
        error={result.error}>
        <Button
          title={session ? 'Continue' : 'Back to sign in'}
          variant="primary"
          size="field"
          onPress={() => router.replace(session ? '/chat' : '/login')}
        />
      </AuthScreen>
    );
  }

  if (result && session) {
    return <Redirect href="/chat" />;
  }

  return <AuthScreen title="Checking your link" detail="This takes a moment." />;
}
