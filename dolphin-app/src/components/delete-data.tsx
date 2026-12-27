import { useState } from 'react';
import { View } from 'react-native';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { authorizedJson } from '@/lib/authorized-json';
import { disconnectConnector, listConnectors } from '@/lib/connectors/api';
import type { Message } from '@/lib/message';
import { setPreference } from '@/lib/preferences';
import { useAuth } from '@/providers/auth-provider';

/** Asks once more, because nothing brings it back. */
export function DeleteData({ userId }: { userId: string }) {
  const { signOut } = useAuth();
  const [step, setStep] = useState<'idle' | 'sure' | 'busy'>('idle');
  const [error, setError] = useState<Message | null>(null);

  async function deleteAll() {
    setError(null);
    setStep('busy');
    try {
      // First, because only this account can take back what Google allowed.
      for (const { id, status } of await listConnectors(userId)) {
        if (status === 'active' || status === 'reconnect') await disconnectConnector(userId, id);
      }
      await authorizedJson(userId, '/memory/account', { method: 'DELETE' });
    } catch (cause) {
      setError({
        title: 'Your data was not deleted',
        advice: cause instanceof Error ? cause.message : 'Try again.',
      });
      setStep('idle');
      return;
    }
    // Next time they meet Dolphin anew.
    setPreference('welcomed', null);
    const { error: signOutError } = await signOut();
    setError(signOutError);
    setStep('idle');
  }

  return (
    <View className="gap-3">
      <View className="gap-3 px-1 sm:flex-row sm:items-center sm:gap-4">
        <View className="sm:flex-1">
          <Text variant="title">{step === 'idle' ? 'Delete my data' : 'Delete it all for good?'}</Text>
          <Text variant="small" tone="soft">
            Your chat, files, memories and reminders. Your Google apps are disconnected, and you are signed out.
          </Text>
        </View>
        <View className="flex-row gap-2 self-end sm:self-auto">
          <Button
            title={step === 'idle' ? 'Delete' : 'Delete all'}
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
