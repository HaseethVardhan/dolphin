import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { adviceFor } from '@/lib/chat/errors';
import type { ReportReason } from '@/lib/chat/types';

const REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'untrue', label: 'Not true' },
  { reason: 'wrong_action', label: 'Did the wrong thing' },
  { reason: 'harmful', label: 'Harmful' },
  { reason: 'other', label: 'Something else' },
];

/** Asks what was wrong with a reply. The server keeps the reason and which reply it was, and nothing of what it says. */
export function Report({ onReport }: { onReport: (reason: ReportReason) => Promise<void> }) {
  const [step, setStep] = useState<'asking' | 'sending' | 'sent'>('asking');
  const [problem, setProblem] = useState<string | null>(null);

  async function send(reason: ReportReason) {
    setStep('sending');
    setProblem(null);
    try {
      await onReport(reason);
      setStep('sent');
    } catch (error) {
      setProblem(adviceFor(error));
      setStep('asking');
    }
  }

  return (
    <View className="gap-2 py-1.5 pl-1.5">
      <Text accessibilityLiveRegion="polite" variant="small" tone={problem ? 'destructive' : 'soft'}>
        {step === 'sent' ? 'Thank you. That helps us make Dolphin better.' : (problem ?? 'What was wrong with it?')}
      </Text>
      {step === 'sent' ? null : (
        <View className="flex-row flex-wrap gap-2">
          {REASONS.map(({ reason, label }) => (
            <Button key={reason} title={label} disabled={step === 'sending'} onPress={() => void send(reason)} />
          ))}
        </View>
      )}
    </View>
  );
}
