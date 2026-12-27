import { useState } from 'react';
import { View } from 'react-native';

import { Alert } from '@/components/ui/alert';
import { Button, TextLink } from '@/components/ui/button';
import { Reveal } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import {
  setHidesWords,
  setKind,
  turnOffNotifications,
  turnOnNotifications,
  useNotifications,
} from '@/hooks/use-notifications';
import type { Access } from '@/lib/notifications/access';
import type { NotificationKind } from '@/lib/notifications/api';
import { openSystemSettings, testThisDevice } from '@/lib/notifications/device';
import { type Message, messageOf } from '@/lib/message';

const KINDS: { id: NotificationKind; label: string; detail: string }[] = [
  { id: 'reminders', label: 'Reminders and tasks', detail: 'When one is due' },
  { id: 'approvals', label: 'Approvals', detail: 'When Dolphin waits for your yes' },
  { id: 'answers', label: 'Answers', detail: 'When one is ready and you are not looking' },
];

const DETAILS: Record<Access, string> = {
  unsupported: '',
  install:
    'On an iPhone or iPad, add Dolphin to your Home Screen first: tap Share, then Add to Home Screen. Open it from there to turn them on.',
  ask: 'Hear from Dolphin while you do something else.',
  allowed: 'Hear from Dolphin while you do something else.',
  blocked: openSystemSettings
    ? 'They are turned off for Dolphin in the settings of your phone.'
    : 'Your browser blocks them. Tap the icon beside the address, allow notifications, then come back.',
};

/** Whether this device is notified, and of what. Not there where no notification could ever arrive. */
export function NotificationsCard({ userId }: { userId: string }) {
  const { access, settings, isOn } = useNotifications();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<Message | null>(null);

  if (!access || access === 'unsupported') return null;

  async function change(work: () => Promise<unknown>, title: string) {
    setError(null);
    setIsBusy(true);
    try {
      await work();
    } catch (cause) {
      setError(messageOf(title, cause));
    }
    setIsBusy(false);
  }

  const toggle = (next: boolean) =>
    next
      ? change(() => turnOnNotifications(userId), 'Notifications could not be turned on')
      : change(() => turnOffNotifications(userId), 'Notifications could not be turned off');

  return (
    <View className="gap-3">
      <View className="rounded-[20px] border border-border bg-card">
        <View className="flex-row items-center gap-4 p-4">
          <View className="flex-1">
            <Text variant="title">Notifications on this device</Text>
            <Text variant="small" tone="soft">
              {DETAILS[access]}
            </Text>
          </View>
          {access === 'ask' || access === 'allowed' ? (
            <Toggle
              label="Notifications on this device"
              isOn={isOn}
              disabled={isBusy}
              onChange={(next) => void toggle(next)}
            />
          ) : access === 'blocked' && openSystemSettings ? (
            <Button title="Open settings" onPress={openSystemSettings} />
          ) : null}
        </View>
        <Reveal>
          {isOn && settings ? (
            <View className="gap-1 border-t border-border px-4 pb-4 pt-3">
              <Text variant="note" tone="muted">
                What you hear about, on all your devices
              </Text>
              {KINDS.map(({ id, label, detail }) => (
                <Choice
                  key={id}
                  label={label}
                  detail={detail}
                  isOn={!settings.muted.includes(id)}
                  onChange={(next) => void change(() => setKind(userId, id, next), 'This could not be changed')}
                />
              ))}
              {settings.hidesWords !== undefined ? (
                <Choice
                  label="Hide what they are about"
                  detail="Your lock screen then only says that there is something"
                  isOn={settings.hidesWords}
                  onChange={(next) =>
                    void change(() => setHidesWords(userId, next), 'This could not be changed')
                  }
                />
              ) : null}
              <SendTest userId={userId} />
            </View>
          ) : null}
        </Reveal>
      </View>
      {error ? <Alert tone="destructive" message={error} /> : null}
    </View>
  );
}

interface ChoiceProps {
  label: string;
  detail: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}

function Choice({ label, detail, isOn, onChange }: ChoiceProps) {
  return (
    <View className="min-h-12 flex-row items-center gap-4">
      <View className="flex-1">
        <Text variant="label">{label}</Text>
        <Text variant="note" tone="muted">
          {detail}
        </Text>
      </View>
      <Toggle label={label} isOn={isOn} onChange={onChange} />
    </View>
  );
}

/** The system can hold notifications back in many ways, and only the user sees whether one arrives. */
function SendTest({ userId }: { userId: string }) {
  const [result, setResult] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function send() {
    setIsSending(true);
    setResult(null);
    try {
      const isSent = await testThisDevice(userId);
      setResult(
        isSent
          ? 'Sent. If nothing shows, look at Focus or Do Not Disturb.'
          : 'It could not be sent. Turn notifications off and on again.',
      );
    } catch (error) {
      setResult(error instanceof Error ? error.message : 'It could not be sent.');
    }
    setIsSending(false);
  }

  return (
    <View className="min-h-6 flex-row flex-wrap items-center gap-x-3 gap-y-1 pt-2">
      <TextLink title={isSending ? 'Sending…' : 'Send a test'} onPress={() => void send()} disabled={isSending} />
      <View accessibilityLiveRegion="polite" className="shrink">
        {result ? (
          <Text variant="note" tone="muted">
            {result}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
