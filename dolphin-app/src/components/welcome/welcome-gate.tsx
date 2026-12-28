import type { User } from '@supabase/supabase-js';
import { usePathname } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Waiting } from '@/components/ui/waiting';
import { AgreementCard } from '@/components/welcome/agreement-card';
import { Welcome } from '@/components/welcome/welcome';
import { useAgreement } from '@/lib/agreement';
import { readFirstTask } from '@/lib/first-task';
import { setPreference, usePreference } from '@/lib/preferences';
import { isDocument } from '@/lib/public-pages';
import { usePast } from '@/providers/chat-provider';

/**
 * Lets someone who has never said anything meet Dolphin first. Everyone else goes straight to their chat, and is asked
 * once for the agreement that the welcome asks for.
 */
export function WelcomeGate({ user, children }: { user: User; children: ReactNode }) {
  const userId = user.id;
  const past = usePast();
  const agreement = useAgreement(userId);
  const pathname = usePathname();
  // They can read what they agree to first, and delete their account without a yes.
  const isAsked = agreement.isOpen && pathname !== '/settings' && !isDocument(pathname);
  const hasMet = usePreference('welcomed')?.userId === userId;
  // Stays so while they delete their data, until they are signed out.
  const [isSettled, setIsSettled] = useState(hasMet);
  if (hasMet && !isSettled) setIsSettled(true);
  // They have typed a task on the landing page already, and want it done.
  const [hasTask] = useState(() => readFirstTask() !== '');

  // They know Dolphin from another device, or from before there was a welcome.
  const isBack = !isSettled && past === 'some';
  useEffect(() => {
    if (isBack) setPreference('welcomed', { userId, name: '' });
  }, [isBack, userId]);

  if (isSettled || hasTask || past === 'some' || past === 'unknown') {
    return (
      <>
        {children}
        {isAsked ? <AgreementCard onAgree={agreement.agree} /> : null}
      </>
    );
  }
  if (past === 'none') return <Welcome user={user} onAgree={agreement.agree} />;
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Waiting label="Loading" />
    </View>
  );
}
