import { useFocusEffect } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useCallback, useRef, useState } from 'react';
import { AppState, useWindowDimensions, View } from 'react-native';

import { SectionScreen } from '@/components/shell/section-screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TravelDot } from '@/components/ui/motion';
import { Segmented } from '@/components/ui/segmented';
import { StatusBadge } from '@/components/ui/status-badge';
import { Text } from '@/components/ui/text';
import {
  deleteMemory,
  listMemories,
  type MemoryItem,
  type MemoryPage,
  type MemoryType,
} from '@/lib/memory/api';
import { describeWhen } from '@/lib/memory/repeat';
import { type Message, messageOf } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

type TabValue = 'all' | MemoryType;

const TABS: { value: TabValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'semantic', label: 'Facts' },
  { value: 'episodic', label: 'Events' },
  { value: 'procedural', label: 'Rules' },
  { value: 'prospective', label: 'Reminders' },
];
/** Below this, five words do not fit beside each other. */
const NARROW = 360;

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
  const [lists, setLists] = useState<Partial<Record<TabValue, MemoryPage>>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const { width } = useWindowDimensions();
  // Nobody knows the width while a page is rendered to HTML.
  const isNarrow = width > 0 && width < NARROW;
  /** `tab` when that kind could not be loaded, which says nothing about the others. */
  const [error, setError] = useState<{ message: Message; tab?: TabValue } | null>(null);
  // Each kind has its own, or a change to one would throw away what is on its way for another.
  const latestRef = useRef<Partial<Record<TabValue, number>>>({});
  /** A list that was asked for before they were deleted still has them. */
  const deletedRef = useRef(new Set<string>());
  const page = lists[tab];
  const shownError = error && (!error.tab || error.tab === tab) ? error : null;

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = (latestRef.current[tab] ?? 0) + 1;
    latestRef.current[tab] = turn;
    try {
      const next = await listMemories(userId, typeOf(tab));
      if (turn !== latestRef.current[tab]) return;
      setLists((known) => ({ ...known, [tab]: without(next, deletedRef.current) }));
      setError((current) => (current?.tab === tab ? null : current));
    } catch (cause) {
      if (turn !== latestRef.current[tab]) return;
      setError({ message: messageOf('Could not load your memories', cause), tab });
    }
  }, [userId, tab]);

  useFocusEffect(
    useCallback(() => {
      void load();
      // Something can have been learned while the app was put away.
      const appState = AppState.addEventListener('change', (next) => {
        if (next === 'active') void load();
      });
      return () => {
        appState.remove();
        setError(null);
      };
    }, [load]),
  );

  async function loadMore() {
    const before = page?.nextBefore;
    if (!userId || !before) return;
    const turn = latestRef.current[tab];
    setIsLoadingMore(true);
    try {
      const next = without(await listMemories(userId, typeOf(tab), before), deletedRef.current);
      // The list may have been loaded anew meanwhile, and then this does not go on from its end.
      if (turn === latestRef.current[tab]) {
        setLists((known) => ({
          ...known,
          [tab]: { ...next, memories: [...(known[tab]?.memories ?? []), ...next.memories] },
        }));
      }
    } catch (cause) {
      setError({ message: messageOf('Could not load older ones', cause) });
    }
    setIsLoadingMore(false);
  }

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
        Object.fromEntries(Object.entries(known).map(([kind, list]) => [kind, without(list, new Set([id]))])),
      );
    } catch (cause) {
      setError({ message: messageOf('Could not delete it', cause) });
      // It may have been forgotten in the chat meanwhile.
      await load();
    }
  }

  return (
    <SectionScreen title="Memory" intro="What Dolphin remembers about you.">
      <Segmented
        label="Kind of memory"
        options={isNarrow ? TABS.map((option) => (option.value === 'prospective' ? { ...option, label: 'Later' } : option)) : TABS}
        value={tab}
        onChange={setTab}
      />

      {shownError ? (
        <Alert
          tone="destructive"
          message={shownError.message}
          action={shownError.tab ? <Button title="Try again" onPress={() => void load()} /> : undefined}
        />
      ) : null}

      {page === undefined ? (
        shownError ? null : (
          <View accessibilityLabel="Loading your memories" className="items-center">
            <TravelDot />
          </View>
        )
      ) : page.memories.length === 0 ? (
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
              {countOf(page) === 1 ? '1 memory' : `${countOf(page)} memories`}
            </Text>
            <Button
              title="Refresh"
              busyTitle={isRefreshing ? 'Refreshing…' : undefined}
              variant="ghost"
              icon="retry"
              onPress={() => void refresh()}
            />
          </View>
          {page.memories.map((item) => (
            <MemoryCard key={item.id} item={item} onDelete={() => forget(item.id)} />
          ))}
          {page.nextBefore ? (
            <View className="items-center pt-1">
              <Button
                title="Show older"
                busyTitle={isLoadingMore ? 'Loading…' : undefined}
                onPress={() => void loadMore()}
              />
            </View>
          ) : null}
        </View>
      )}
    </SectionScreen>
  );
}

function typeOf(tab: TabValue): MemoryType | undefined {
  return tab === 'all' ? undefined : tab;
}

/** A page without some of its memories. Those count no more either. */
function without(page: MemoryPage, ids: Set<string>): MemoryPage {
  const memories = page.memories.filter(({ id }) => !ids.has(id));
  const gone = page.memories.length - memories.length;
  return { ...page, memories, total: page.total === undefined ? undefined : page.total - gone };
}

function countOf({ memories, total }: MemoryPage): number {
  return total ?? memories.length;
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
        <Text accessibilityLiveRegion="polite" variant="note" tone="muted" className="min-w-[84px] flex-1">
          {step === 'idle' ? formatDate(item.updatedAt) : 'Delete it for good?'}
        </Text>
        <View className="flex-row gap-2">
          <Button
            title={step === 'idle' ? 'Delete' : 'Yes, delete'}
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
