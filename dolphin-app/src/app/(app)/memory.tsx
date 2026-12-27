import { useFocusEffect } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { ErrorAction } from '@/components/error-action';
import { SectionScreen } from '@/components/shell/section-screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { StatusBadge } from '@/components/ui/status-badge';
import { Text } from '@/components/ui/text';
import { Waiting } from '@/components/ui/waiting';
import { useOnReturn } from '@/hooks/use-on-return';
import { deleteMemory, listMemories, type MemoryItem, type MemoryType } from '@/lib/memory/api';
import { describeWhen } from '@/lib/memory/repeat';
import { type Message, messageOf } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

type TabValue = 'all' | MemoryType;

const TABS: { value: TabValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'semantic', label: 'Facts' },
  { value: 'episodic', label: 'Events' },
  { value: 'procedural', label: 'Rules' },
  { value: 'prospective', label: 'Due' },
];

const TYPE_LABELS: Record<MemoryType, string> = {
  semantic: 'Fact',
  episodic: 'Event',
  procedural: 'Rule',
  prospective: 'Reminder',
};

export function generateMetadata(): Metadata {
  return { title: 'Memory · Dolphin', robots: { index: false } };
}

export default function MemoryScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const [tab, setTab] = useState<TabValue>('all');
  /** Each kind as the server last had it, so what is shown always belongs to the one that is picked. */
  const [lists, setLists] = useState<Partial<Record<TabValue, MemoryItem[]>>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  /** `tab` when that kind could not be loaded, which says nothing about the others. */
  const [error, setError] = useState<{ message: Message; tab?: TabValue } | null>(null);
  // Each kind has its own, or a change to one would throw away what is on its way for another.
  const latestRef = useRef<Partial<Record<TabValue, number>>>({});
  /** A list that was asked for before they were deleted still has them. */
  const deletedRef = useRef(new Set<string>());
  const items = lists[tab];
  const shownError = error && (!error.tab || error.tab === tab) ? error : null;

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = (latestRef.current[tab] ?? 0) + 1;
    latestRef.current[tab] = turn;
    try {
      const all = await listMemories(userId, tab === 'all' ? undefined : tab);
      if (turn !== latestRef.current[tab]) return;
      const next = all.filter(({ id }) => !deletedRef.current.has(id));
      setLists((known) => ({ ...known, [tab]: next }));
      setError((current) => (current?.tab === tab ? null : current));
    } catch (cause) {
      if (turn !== latestRef.current[tab]) return;
      setError({ message: messageOf('Could not load your memories', cause), tab });
    }
  }, [userId, tab]);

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

  async function forget(id: string) {
    if (!userId) return;
    setError(null);
    try {
      await deleteMemory(userId, id);
      deletedRef.current.add(id);
      setLists((known) =>
        Object.fromEntries(
          Object.entries(known).map(([kind, list]) => [kind, list.filter((item) => item.id !== id)]),
        ),
      );
    } catch (cause) {
      setError({ message: messageOf('Could not delete it', cause) });
      // It may have been forgotten in the chat meanwhile.
      await load();
    }
  }

  return (
    <SectionScreen title="Memory" intro="What Dolphin remembers about you.">
      <Segmented label="Kind of memory" options={TABS} value={tab} onChange={setTab} />

      {shownError ? (
        <Alert
          tone="destructive"
          message={shownError.message}
          action={
            shownError.tab || shownError.message.isSignedOut ? (
              <ErrorAction message={shownError.message} onRetry={load} />
            ) : undefined
          }
        />
      ) : null}

      {items === undefined ? (
        shownError ? null : (
          <Waiting label="Loading your memories" />
        )
      ) : items.length === 0 ? (
        <View className="gap-1 rounded-[20px] border border-border bg-card p-5">
          <Text variant="title">Nothing saved here yet</Text>
          <Text variant="small" tone="soft">
            Chat or talk as usual. What Dolphin should still know next time appears here by itself.
          </Text>
        </View>
      ) : (
        <View className="gap-3">
          <View className="flex-row items-center justify-between">
            <Text variant="small" tone="soft">
              {items.length === 1 ? '1 memory' : `${items.length} memories`}
            </Text>
            <Button
              title="Refresh"
              busyTitle={isRefreshing ? 'Refreshing…' : undefined}
              variant="ghost"
              icon="retry"
              onPress={() => void refresh()}
            />
          </View>
          {items.map((item) => (
            <MemoryCard key={item.id} item={item} onDelete={() => forget(item.id)} />
          ))}
        </View>
      )}
    </SectionScreen>
  );
}

function MemoryCard({ item, onDelete }: { item: MemoryItem; onDelete: () => Promise<void> }) {
  const [step, setStep] = useState<'idle' | 'sure' | 'busy'>('idle');
  const detail = formatDetail(item);
  const title = item.type === 'episodic' && typeof item.data.title === 'string'
    ? item.data.title
    : null;

  async function confirm() {
    setStep('busy');
    await onDelete();
    setStep('idle');
  }

  return (
    <View className="gap-3 rounded-[20px] border border-border bg-card p-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <StatusBadge
          label={TYPE_LABELS[item.type]}
          icon={item.type === 'prospective' ? 'clock' : item.type === 'procedural' ? 'sliders' : 'bookmark'}
          tone={item.pinned ? 'success' : 'neutral'}
        />
        {item.pinned && item.type === 'semantic' ? (
          <StatusBadge label="Always in mind" icon="check" tone="pending" />
        ) : null}
        {item.reminder?.status === 'waiting_approval' ? (
          <StatusBadge label="Needs approval" icon="alert" tone="warning" />
        ) : null}
      </View>

      <View className="gap-1">
        {title ? <Text variant="title">{title}</Text> : null}
        <Text>{item.content}</Text>
        {detail ? (
          <Text variant="small" tone="soft">
            {detail}
          </Text>
        ) : null}
      </View>

      <View className="flex-row flex-wrap items-center gap-2 pt-1">
        <Text variant="note" tone="muted" className="min-w-[84px] flex-1">
          {step === 'idle' ? formatDate(item.updatedAt) : 'Forget it for good?'}
        </Text>
        <View className="flex-row gap-2">
          <Button
            title="Delete"
            busyTitle={step === 'busy' ? 'Deleting…' : undefined}
            variant={step === 'idle' ? 'secondary' : 'primary'}
            onPress={() => (step === 'idle' ? setStep('sure') : void confirm())}
          />
          {/* It comes to where the other button was, so a double click keeps it. */}
          {step === 'sure' ? <Button title="Keep" variant="ghost" onPress={() => setStep('idle')} /> : null}
        </View>
      </View>
    </View>
  );
}

function formatDetail(item: MemoryItem): string | null {
  const { type, data, reminder, expiresAt } = item;
  const parts: string[] = [];
  if (type === 'procedural' && typeof data.trigger === 'string' && data.trigger !== 'always') {
    parts.push(`When: ${data.trigger}`);
  }
  if (type === 'episodic' && typeof data.outcome === 'string') {
    parts.push(`Outcome: ${data.outcome}`);
  }
  if (reminder) {
    parts.push(describeWhen(item));
    if (reminder.status === 'done') parts.push('Done');
    if (reminder.status === 'cancelled') parts.push('Cancelled');
  }
  if (expiresAt) {
    parts.push(`Kept until ${formatDate(expiresAt)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
