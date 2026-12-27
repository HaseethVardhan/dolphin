import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { type LimitKind, resetTime } from '@/lib/limits';
import { type Message, messageOf } from '@/lib/message';
import { deleteFilesBefore, readUsage, type Usage } from '@/lib/usage';

const NAMES: Partial<Record<LimitKind, string>> = {
  replies: 'Messages',
  callSeconds: 'Talking',
  files: 'Files',
  web: 'Web searches',
  work: 'Longer work',
};
const OLD_MS = 30 * 24 * 60 * 60_000;
/** A normal day looks calm. Only what is nearly used up shows how much is left. */
const NEARLY = 0.8;

/** How much of the day is used, and the files that are kept. Not there while the server cannot say it. */
export function UsageCard({ userId }: { userId: string }) {
  const [usage, setUsage] = useState<Usage | null>(null);

  const load = useCallback(async () => {
    const next = await readUsage(userId).catch(() => null);
    if (next) setUsage(next);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!usage) return null;
  const { resetsAt, today, storage } = usage;

  return (
    <View className="gap-5 rounded-[20px] border border-border bg-card p-4">
      <View>
        <Text variant="title">Usage</Text>
        <Text variant="small" tone="soft">
          What you have used today. It starts again at {resetTime(resetsAt)}.
        </Text>
      </View>
      <View className="gap-3">
        {today.map(({ kind, used, most }) => {
          const name = NAMES[kind];
          return name ? (
            <Amount key={kind} name={name} used={used} most={most} unit={kind === 'callSeconds' ? 'min' : ''} />
          ) : null;
        })}
      </View>
      <View className="gap-3">
        <Amount name="Files kept" used={storage.usedMb} most={storage.mostMb} unit="MB" />
        {storage.usedMb > 0 ? <DeleteOldFiles userId={userId} onDeleted={load} /> : null}
      </View>
    </View>
  );
}

function Amount({ name, used, most, unit }: { name: string; used: number; most: number; unit: string }) {
  const amount = `${used} of ${most} ${unit}`.trim();
  const share = most > 0 ? Math.min(1, used / most) : 1;

  return (
    <View accessible accessibilityLabel={`${name}: ${amount}`} className="gap-1.5">
      <View className="flex-row items-center justify-between gap-4">
        <Text variant="small">{name}</Text>
        <Text variant="small" tone="soft" className="tabular-nums">
          {amount}
        </Text>
      </View>
      {share >= NEARLY ? (
        <View className="h-[3px] overflow-hidden rounded-full bg-muted">
          <View className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
        </View>
      ) : null}
    </View>
  );
}

/** Asks once more, because nothing brings them back. */
function DeleteOldFiles({ userId, onDeleted }: { userId: string; onDeleted: () => Promise<void> }) {
  const [step, setStep] = useState<'idle' | 'sure' | 'busy'>('idle');
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<Message | null>(null);

  async function deleteOld() {
    setStep('busy');
    setError(null);
    try {
      const count = await deleteFilesBefore(userId, new Date(Date.now() - OLD_MS));
      setResult(count === 0 ? 'No file is that old.' : count === 1 ? '1 file is deleted.' : `${count} files are deleted.`);
      await onDeleted();
    } catch (cause) {
      setError(messageOf('Your files were not deleted', cause));
    }
    setStep('idle');
  }

  return (
    <View className="gap-3">
      <View accessibilityLiveRegion="polite">
        {step === 'idle' && !result ? null : (
          <Text variant="small" tone="soft">
            {step === 'idle'
              ? result
              : 'Delete all files that are older than 30 days? Dolphin still knows what was in them.'}
          </Text>
        )}
      </View>
      <View className="flex-row gap-2">
        <Button
          title={step === 'idle' ? 'Delete old files' : 'Delete'}
          busyTitle={step === 'busy' ? 'Deleting…' : undefined}
          onPress={() => {
            setResult(null);
            if (step === 'idle') setStep('sure');
            else void deleteOld();
          }}
        />
        {step === 'sure' ? <Button title="Keep" variant="ghost" onPress={() => setStep('idle')} /> : null}
      </View>
      {error ? <Alert tone="destructive" message={error} /> : null}
    </View>
  );
}
