import { useState } from 'react';
import { View } from 'react-native';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { authorizedJson } from '@/lib/authorized-json';
import { sayFarewell } from '@/lib/farewell';
import { type Message, messageOf } from '@/lib/message';
import { setPreference } from '@/lib/preferences';
import { useAuth } from '@/providers/auth-provider';

/** To begin again with an empty Dolphin. */
export function DeleteData({ userId }: { userId: string }) {
  return (
    <DeleteForGood
      userId={userId}
      title="Delete my data"
      what="Your chat, files, memories and reminders. Your apps are disconnected and you are signed out, but your account stays."
      path="/memory/account"
      failed="Your data was not deleted"
      farewell={{ title: 'Your data is deleted', advice: 'Sign in again to start over with an empty Dolphin.' }}
    />
  );
}

interface DeleteForGoodProps {
  userId: string;
  title: string;
  /** Exactly what is gone afterwards. */
  what: string;
  path: string;
  failed: string;
  farewell: Message;
}

/** Asks once more, because nothing brings it back. The server disconnects the apps, and goes on when one is away. */
export function DeleteForGood({ userId, title, what, path, failed, farewell }: DeleteForGoodProps) {
  const { signOut } = useAuth();
  const [step, setStep] = useState<'idle' | 'sure' | 'busy'>('idle');
  const [error, setError] = useState<Message | null>(null);

  async function deleteAll() {
    setError(null);
    setStep('busy');
    try {
      await authorizedJson(userId, path, { method: 'DELETE' });
    } catch (cause) {
      setError(messageOf(failed, cause));
      setStep('idle');
      return;
    }
    // Next time they meet Dolphin anew.
    setPreference('welcomed', null);
    sayFarewell(farewell);
    const { error: signOutError } = await signOut();
    setError(signOutError);
    setStep('idle');
  }

  return (
    <View className="gap-3">
      <View className="gap-3 px-1 sm:flex-row sm:items-center sm:gap-4">
        <View className="sm:flex-1">
          <Text accessibilityLiveRegion="polite" variant="title">
            {step === 'idle' ? title : 'Delete it all for good?'}
          </Text>
          <Text variant="small" tone="soft">
            {what}
          </Text>
        </View>
        <View className="flex-row gap-2 self-end sm:self-auto">
          <Button
            title={step === 'idle' ? 'Delete' : 'Yes, delete all'}
            busyTitle={step === 'busy' ? 'Deleting…' : undefined}
            onPress={() => (step === 'idle' ? setStep('sure') : void deleteAll())}
          />
          {/* It comes to where the other button was, so a double click keeps it all. */}
          {step === 'sure' ? (
            <Button title="Keep" variant="ghost" onPress={() => setStep('idle')} />
          ) : null}
        </View>
      </View>
      {error ? <Alert tone="destructive" message={error} /> : null}
    </View>
  );
}
