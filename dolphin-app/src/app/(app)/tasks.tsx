import { useFocusEffect } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { ErrorAction } from '@/components/error-action';
import { NotificationsHint } from '@/components/notifications/notifications-hint';
import { SectionScreen } from '@/components/shell/section-screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { type Status, StatusBadge } from '@/components/ui/status-badge';
import { Text } from '@/components/ui/text';
import { Waiting } from '@/components/ui/waiting';
import { useOnReturn } from '@/hooks/use-on-return';
import {
  actOnReminder,
  listReminders,
  type MemoryItem,
  type ReminderAction,
  type ReminderInfo,
} from '@/lib/memory/api';
import { describeWhen } from '@/lib/memory/repeat';
import { type Message, messageOf } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

export function generateMetadata(): Metadata {
  return { title: 'Tasks · Dolphin', robots: { index: false } };
}

export default function TasksScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  /** Null until the server has said what there is. */
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<{ message: Message; canReload: boolean } | null>(null);
  // What was asked for before the last change is out of date when it comes.
  const latestRef = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = ++latestRef.current;
    try {
      const next = await listReminders(userId);
      if (turn !== latestRef.current) return;
      setItems(next.sort(byWhatComesNext));
      setError((current) => (current?.canReload ? null : current));
    } catch (cause) {
      if (turn !== latestRef.current) return;
      setError({ message: messageOf('Could not load your tasks', cause), canReload: true });
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => setError(null);
    }, [load]),
  );
  useOnReturn(load);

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

  return (
    <SectionScreen title="Tasks" intro="What Dolphin will do or remind you of.">
      {error ? (
        <Alert
          tone="destructive"
          message={error.message}
          action={
            error.canReload || error.message.isSignedOut ? (
              <ErrorAction message={error.message} onRetry={load} />
            ) : undefined
          }
        />
      ) : null}

      {items === null ? (
        error ? null : (
          <Waiting label="Loading your tasks" />
        )
      ) : items.length === 0 ? (
        <View className="gap-1 rounded-[20px] border border-border bg-card p-5">
          <Text variant="title">Nothing planned yet</Text>
          <Text variant="small" tone="soft">
            Say it in the chat or on a call, such as “Remind me to pay the electricity bill on Friday”.
          </Text>
        </View>
      ) : (
        <View className="gap-3">
          <View className="flex-row items-center justify-between">
            <Text variant="small" tone="soft">
              {items.length === 1 ? '1 task' : `${items.length} tasks`}
            </Text>
            <Button
              title="Refresh"
              busyTitle={isRefreshing ? 'Refreshing…' : undefined}
              variant="ghost"
              icon="retry"
              onPress={() => void refresh()}
            />
          </View>
          {userId && items.some(({ reminder }) => reminder && isOpen(reminder)) ? (
            <NotificationsHint userId={userId} />
          ) : null}
          {items.map((item) =>
            item.reminder ? (
              <TaskCard
                key={item.id}
                item={item}
                reminder={item.reminder}
                onAct={(action) => act(item.id, action)}
              />
            ) : null,
          )}
        </View>
      )}
    </SectionScreen>
  );
}

function isOpen({ status }: ReminderInfo): boolean {
  return status === 'pending' || status === 'waiting_approval';
}

/** What is still to come, the next one first. Then what is over, as the server has it: the newest first. */
function byWhatComesNext({ reminder: one }: MemoryItem, { reminder: other }: MemoryItem): number {
  if (!one || !other) return 0;
  if (isOpen(one) !== isOpen(other)) return isOpen(one) ? -1 : 1;
  if (!isOpen(one)) return 0;
  const timeOf = ({ dueAt }: ReminderInfo) => (dueAt ? Date.parse(dueAt) : Number.MAX_SAFE_INTEGER);
  return timeOf(one) - timeOf(other);
}

/** Nothing for one that simply waits for its time. */
function statusOf({ status, kind, lastRunAt }: ReminderInfo): Status | null {
  switch (status) {
    case 'pending':
      return null;
    case 'waiting_approval':
      return { label: 'Needs approval', icon: 'alert', tone: 'warning' };
    case 'cancelled':
      return { label: 'Cancelled', icon: 'close', tone: 'neutral' };
    case 'done':
      // It was sent, which does not say that the user has done it.
      return { label: kind === 'remind' && lastRunAt ? 'Reminded' : 'Done', icon: 'check', tone: 'success' };
  }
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

  const button = (action: ReminderAction, title: string, variant?: 'primary') => (
    <Button
      title={title}
      variant={variant}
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

      {!isOpen(reminder) ? null : isAsking ? (
        <View className="flex-row flex-wrap items-center gap-2 pt-1">
          <Text variant="note" tone="muted" className="min-w-[84px] flex-1">
            Are you sure?
          </Text>
          <View className="flex-row gap-2">
            {/* First, so a double click on the button that asked never lands on the one that does it. */}
            <Button
              title="Keep"
              variant="ghost"
              disabled={busy !== null}
              onPress={() => setIsAsking(false)}
            />
            {button('cancel', repeats ? 'Stop repeating' : 'Cancel it')}
          </View>
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center gap-2 pt-1">
          {reminder.status === 'waiting_approval' ? button('approve', 'Approve', 'primary') : null}
          {reminder.status === 'waiting_approval' && repeats ? button('skip', 'Skip this time') : null}
          {repeats ? null : button('complete', 'Mark done')}
          <Button
            title={repeats ? 'Stop repeating' : 'Cancel'}
            // Without a border it would look out of line on its own.
            variant={repeats && reminder.status === 'pending' ? 'secondary' : 'ghost'}
            disabled={busy !== null}
            onPress={() => setIsAsking(true)}
          />
        </View>
      )}
    </View>
  );
}
