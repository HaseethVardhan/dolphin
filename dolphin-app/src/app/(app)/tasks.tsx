import { useFocusEffect } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useCallback, useRef, useState } from 'react';
import { AppState, View } from 'react-native';

import { NotificationsHint } from '@/components/notifications/notifications-hint';
import { SectionScreen } from '@/components/shell/section-screen';
import { Alert } from '@/components/ui/alert';
import { Button, TextLink } from '@/components/ui/button';
import { TravelDot } from '@/components/ui/motion';
import { type Status, StatusBadge } from '@/components/ui/status-badge';
import { Text } from '@/components/ui/text';
import {
  actOnReminder,
  listReminders,
  type MemoryItem,
  type ReminderAction,
  type ReminderInfo,
} from '@/lib/memory/api';
import { describeWhen, isOpen } from '@/lib/memory/repeat';
import { type Message, messageOf } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

/** What is over is there to look something up, and hardly anyone does. */
const MOST_OVER = 5;

export function generateMetadata(): Metadata {
  return { title: 'Tasks · Dolphin', robots: { index: false } };
}

export default function TasksScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  /** Null until the server has said what there is. */
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [areAllShown, setAreAllShown] = useState(false);
  const [error, setError] = useState<{ message: Message; canReload: boolean } | null>(null);
  // What was asked for before the last change is out of date when it comes.
  const latestRef = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = ++latestRef.current;
    try {
      const next = await listReminders(userId);
      if (turn !== latestRef.current) return;
      setItems(next);
      setError((current) => (current?.canReload ? null : current));
    } catch (cause) {
      if (turn !== latestRef.current) return;
      setError({ message: messageOf('Could not load your tasks', cause), canReload: true });
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      // One can have come while the app was put away.
      const appState = AppState.addEventListener('change', (next) => {
        if (next === 'active') void load();
      });
      return () => {
        appState.remove();
        setError(null);
      };
    }, [load]),
  );

  async function refresh() {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  }

  async function act(id: string, action: ReminderAction) {
    if (!userId) return;
    setError(null);
    try {
      const updated = await actOnReminder(userId, id, action);
      latestRef.current++;
      setItems((all) => all && all.map((item) => (item.id === id ? updated : item)));
    } catch (cause) {
      setError({ message: messageOf('Could not change it', cause), canReload: false });
      // It may have changed in the chat meanwhile.
      await load();
    }
  }

  const planned = (items ?? []).filter(({ reminder }) => reminder && isOpen(reminder)).sort(byTime);
  const over = (items ?? []).filter(({ reminder }) => reminder && !isOpen(reminder)).sort(newestFirst);
  const shownOver = areAllShown ? over : over.slice(0, MOST_OVER);
  const cardOf = (item: MemoryItem) =>
    item.reminder ? (
      <TaskCard key={item.id} item={item} reminder={item.reminder} onAct={(action) => act(item.id, action)} />
    ) : null;

  return (
    <SectionScreen
      title="Tasks"
      intro="What Dolphin reminds you of or brings up. To change one, tell Dolphin in the chat.">
      {error ? (
        <Alert
          tone="destructive"
          message={error.message}
          action={error.canReload ? <Button title="Try again" onPress={() => void load()} /> : undefined}
        />
      ) : null}

      {items === null ? (
        error ? null : (
          <View accessibilityLabel="Loading your tasks" className="items-center">
            <TravelDot />
          </View>
        )
      ) : (
        <>
          <View className="gap-3">
            <View className="flex-row items-center justify-between">
              <Text accessibilityRole="header" variant="title">
                {planned.length > 0 ? `Coming up · ${planned.length}` : 'Coming up'}
              </Text>
              <Button
                title="Refresh"
                busyTitle={isRefreshing ? 'Refreshing…' : undefined}
                variant="ghost"
                icon="retry"
                onPress={() => void refresh()}
              />
            </View>
            {planned.length === 0 ? (
              <View className="gap-1 rounded-[20px] border border-border bg-card p-5">
                <Text variant="title">Nothing planned</Text>
                <Text variant="small" tone="soft">
                  Say “Remind me to pay the electricity bill on Friday” in the chat or on a call.
                </Text>
              </View>
            ) : null}
            {userId && planned.length > 0 ? <NotificationsHint userId={userId} /> : null}
            {planned.map(cardOf)}
          </View>

          {over.length > 0 ? (
            <View className="gap-3">
              <Text accessibilityRole="header" variant="title">
                Earlier
              </Text>
              {shownOver.map(cardOf)}
              {over.length > shownOver.length ? (
                <View className="items-start px-1 pt-1">
                  <TextLink title={`Show all ${over.length}`} onPress={() => setAreAllShown(true)} />
                </View>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </SectionScreen>
  );
}

/** The next one first, and those that wait for a topic last. */
function byTime({ reminder: one }: MemoryItem, { reminder: other }: MemoryItem): number {
  const timeOf = (reminder: MemoryItem['reminder']) =>
    reminder?.dueAt ? Date.parse(reminder.dueAt) : Number.MAX_SAFE_INTEGER;
  return timeOf(one) - timeOf(other);
}

function newestFirst({ reminder: one }: MemoryItem, { reminder: other }: MemoryItem): number {
  const timeOf = (reminder: MemoryItem['reminder']) => Date.parse(reminder?.lastRunAt ?? reminder?.dueAt ?? '') || 0;
  return timeOf(other) - timeOf(one);
}

/** Nothing for one that simply waits for its time. */
function statusOf({ status, kind, lastRunAt }: ReminderInfo): Status | null {
  if (status === 'cancelled') return { label: 'Cancelled', icon: 'close', tone: 'neutral' };
  if (status !== 'done') return null;
  // It was brought up in the chat, which does not say that anyone has done it.
  if (lastRunAt) return { label: kind === 'task' ? 'Asked you' : 'Reminded', icon: 'check', tone: 'neutral' };
  return { label: 'Done', icon: 'check', tone: 'success' };
}

interface TaskCardProps {
  item: MemoryItem;
  reminder: ReminderInfo;
  onAct: (action: ReminderAction) => Promise<void>;
}

function TaskCard({ item, reminder, onAct }: TaskCardProps) {
  const [busy, setBusy] = useState<ReminderAction | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const status = statusOf(reminder);
  const repeats = reminder.repeatRule !== null;

  async function act(action: ReminderAction) {
    setBusy(action);
    await onAct(action);
    setBusy(null);
    setIsAsking(false);
  }

  const button = (action: ReminderAction, title: string) => (
    <Button
      title={title}
      busyTitle={busy === action ? 'Saving…' : undefined}
      disabled={busy !== null}
      onPress={() => void act(action)}
    />
  );

  return (
    <View className="gap-3 rounded-[20px] border border-border bg-card p-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <StatusBadge
          label={reminder.kind === 'task' ? 'Task' : 'Reminder'}
          icon={reminder.kind === 'task' ? 'tasks' : 'clock'}
          tone="neutral"
        />
        {status ? <StatusBadge {...status} /> : null}
      </View>

      <View className="gap-1">
        <Text variant="title">{item.content}</Text>
        <Text variant="small" tone="soft">
          {describeWhen(item)}
        </Text>
      </View>

      {isOpen(reminder) ? (
        <View className="flex-row flex-wrap items-center gap-2 pt-1">
          {/* It is there all the time, so the question is read aloud when it comes. */}
          <View accessibilityLiveRegion="polite" className={isAsking ? 'min-w-[84px] flex-1' : 'sr-only'}>
            {isAsking ? (
              <Text variant="note" tone="muted">
                {repeats ? 'Stop it for good?' : 'Cancel it for good?'}
              </Text>
            ) : null}
          </View>
          {isAsking ? (
            <View className="flex-row gap-2">
              {/* First, so a double click on the button that asked never lands on the one that does it. */}
              <Button
                title="Keep"
                variant="ghost"
                disabled={busy !== null}
                onPress={() => setIsAsking(false)}
              />
              {button('cancel', repeats ? 'Yes, stop it' : 'Yes, cancel it')}
            </View>
          ) : (
            <>
              {repeats ? null : button('complete', 'Mark done')}
              <Button
                title={repeats ? 'Stop repeating' : 'Cancel'}
                // Without a border it would look out of line on its own.
                variant={repeats ? 'secondary' : 'ghost'}
                disabled={busy !== null}
                onPress={() => setIsAsking(true)}
              />
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}
