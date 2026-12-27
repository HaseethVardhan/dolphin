import type { User } from '@supabase/supabase-js';
import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';

import { TravelDot } from '@/components/ui/motion';
import { Welcome } from '@/components/welcome/welcome';
import { readFirstTask } from '@/lib/first-task';
import { syncPushNotifications } from '@/lib/notifications';
import { setPreference, usePreference } from '@/lib/preferences';
import { usePast } from '@/providers/chat-provider';

/** Lets someone who has never said anything meet Dolphin first. Everyone else goes straight to their chat. */
export function WelcomeGate({ user, children }: { user: User; children: ReactNode }) {
  const userId = user.id;
  const past = usePast();
  const hasMet = usePreference('welcomed')?.userId === userId;
  // Stays so while they delete their data, until they are signed out.
  const [isSettled, setIsSettled] = useState(hasMet);
  if (hasMet && !isSettled) setIsSettled(true);
  // They have typed a task on the landing page already, and want it done.
  const [hasTask] = useState(() => readFirstTask() !== '');

  useEffect(() => {
    if (hasMet) void syncPushNotifications(userId);
  }, [hasMet, userId]);

  // They know Dolphin from another device, or from before there was a welcome.
  const isBack = !isSettled && past === 'some';
  useEffect(() => {
    if (isBack) setPreference('welcomed', { userId, name: '' });
  }, [isBack, userId]);

  if (isSettled || hasTask || past === 'some' || past === 'unknown') return children;
  if (past === 'none') return <Welcome user={user} />;
  return (
    <View accessibilityLabel="Loading" className="flex-1 items-center justify-center bg-background">
      <TravelDot />
    </View>
  );
}
