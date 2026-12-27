import { useLinkingURL } from 'expo-linking';
import { type Href, Redirect, useRouter } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useEffect, useMemo, useState } from 'react';

import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/ui/button';
import type { AuthActionResult } from '@/lib/auth-errors';
import {
  completeAuthRedirect,
  isOpenedBefore,
  type MailLink,
  mailLinkIn,
  openMailLink,
} from '@/lib/auth-redirect';
import { takeWantedScreen } from '@/lib/wanted-screen';
import { useAuth } from '@/providers/auth-provider';

const MAIL: Record<MailLink['type'], { title: string; detail: string; busy: string }> = {
  email: { title: 'Confirm your email', detail: 'Then you are signed in.', busy: 'Confirming…' },
  recovery: { title: 'Reset your password', detail: 'You choose a new one next.', busy: 'Checking…' },
};

export function generateMetadata(): Metadata {
  return { title: 'Checking your link · Dolphin', robots: { index: false } };
}

export default function AuthCallbackScreen() {
  const url = useLinkingURL();
  const router = useRouter();
  const { session } = useAuth();
  const link = useMemo(() => (url ? mailLinkIn(url) : null), [url]);
  const [result, setResult] = useState<AuthActionResult | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const isOld = url !== null && session !== null && isOpenedBefore(url);
  const isIn = isOld || (result !== null && !result.error && !result.notice && session !== null);
  const [wanted] = useState(takeWantedScreen);

  useEffect(() => {
    if (url && !link && !isOld) completeAuthRedirect(url).then(setResult);
  }, [url, link, isOld]);

  if (isIn) return <Redirect href={(wanted ?? '/chat') as Href} />;

  if (result?.error) {
    return (
      <AuthScreen title="That did not work" detail="Here is why." error={result.error}>
        <Button
          title={session ? 'Continue' : 'Back to sign in'}
          variant="primary"
          size="field"
          onPress={() => router.replace(session ? '/chat' : '/login')}
        />
      </AuthScreen>
    );
  }

  if (result?.notice) {
    return (
      <AuthScreen title={result.notice.title} detail={result.notice.advice}>
        <Button title="Sign in" variant="primary" size="field" onPress={() => router.replace('/login')} />
      </AuthScreen>
    );
  }

  if (link) {
    const { title, detail, busy } = MAIL[link.type];
    return (
      <AuthScreen title={title} detail={link.email ? `For ${link.email}. ${detail}` : detail}>
        <Button
          title="Continue"
          busyTitle={isOpening ? busy : undefined}
          variant="primary"
          size="field"
          onPress={() => {
            setIsOpening(true);
            openMailLink(link).then(setResult);
          }}
        />
      </AuthScreen>
    );
  }

  return <AuthScreen title="Checking your link" detail="This takes a moment." />;
}
