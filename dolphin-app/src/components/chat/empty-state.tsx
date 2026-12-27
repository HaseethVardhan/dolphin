import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { type Dock, DockedScrollView } from '@/components/keyboard/keyboard';
import { Icon } from '@/components/ui/icon';
import { Appear, Press, Reveal } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { type Connector, listConnectors } from '@/lib/connectors/api';
import { usePreference } from '@/lib/preferences';

const SUGGESTIONS = [
  { kind: 'Compare', text: 'Compare health insurance for my parents, both over 60, and tell me what to ask' },
  { kind: 'Plan', text: 'Mummy papa ke liye Jaipur ka 3 din ka plan banao, kam chalna pade' },
  { kind: 'Sort out', text: 'My landlord won’t return my deposit. Find the rules and write him a firm message' },
  { kind: 'Learn', text: 'Find free courses to learn Excel and turn them into a two-week plan' },
];

const CONNECT_MAIL = 'Connect Gmail, and Dolphin can read and answer your mail';
const READ_MAIL = 'Look through my new mail and tell me what needs an answer';

function greeting(name: string): string {
  const hour = new Date().getHours();
  const part = hour < 5 || hour >= 17 ? 'evening' : hour < 12 ? 'morning' : 'afternoon';
  return `Good ${part}${name && `, ${name}`}.`;
}

/** Null until the server has said it, or when it cannot connect anything. */
function useGmail(userId: string): Connector['status'] | null {
  const [status, setStatus] = useState<Connector['status'] | null>(null);

  useEffect(() => {
    let isGone = false;
    listConnectors(userId)
      .then((all) => {
        if (!isGone) setStatus(all.find(({ id }) => id === 'gmail')?.status ?? null);
      })
      // It is only an idea for a first task. The screen for connections says what is wrong.
      .catch(() => {});
    return () => {
      isGone = true;
    };
  }, [userId]);

  return status;
}

interface EmptyStateProps {
  userId: string;
  isRoomy: boolean;
  /** Room to leave for Dolphin. */
  top: number;
  dock: Dock;
  onPick: (text: string) => void;
}

export function EmptyState({ userId, isRoomy, top, dock, onPick }: EmptyStateProps) {
  const router = useRouter();
  const welcomed = usePreference('welcomed');
  const [title] = useState(() => greeting(welcomed?.userId === userId ? welcomed.name : ''));
  const gmail = useGmail(userId);
  const titleVariant = isRoomy ? 'displayLarge' : 'display';

  return (
    <DockedScrollView
      dock={dock}
      endSpace={24}
      isFilled
      contentContainerClassName={cn(
        'grow px-4 md:px-6',
        isRoomy ? 'justify-center gap-10' : 'justify-end gap-7',
      )}
      contentContainerStyle={{ paddingTop: top + 16 }}
      keyboardShouldPersistTaps="handled">
      <Appear>
        <Text accessibilityRole="header" variant={titleVariant}>
          {title}
        </Text>
        <Text variant={titleVariant} tone="muted">
          What needs doing?
        </Text>
      </Appear>
      <View className="border-b border-border">
        {SUGGESTIONS.map(({ kind, text }, index) => (
          <Appear key={text} delay={80 + index * 50}>
            <Suggestion kind={kind} text={text} onPress={() => onPick(text)} />
          </Appear>
        ))}
        <Reveal>
          {gmail === 'active' ? (
            <Suggestion kind="Mail" text={READ_MAIL} onPress={() => onPick(READ_MAIL)} />
          ) : gmail === 'not_connected' ? (
            <Suggestion
              kind="Mail"
              text={CONNECT_MAIL}
              onPress={() => router.navigate('/connections')}
            />
          ) : null}
        </Reveal>
      </View>
    </DockedScrollView>
  );
}

function Suggestion({ kind, text, onPress }: { kind: string; text: string; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      onPress={onPress}
      pressedScale={0.99}
      className={cn('border-t border-border', FOCUS_RING_INSET)}
      surfaceClassName={cn(
        'min-h-[54px] flex-row items-center gap-4 py-3 web:hover:bg-accent',
        HOVER,
      )}>
      <Text variant="small" tone="soft" className="hidden w-[68px] md:flex">
        {kind}
      </Text>
      <Text className="flex-1">{text}</Text>
      <Icon name="arrowRight" className="mr-1 text-control" />
    </Press>
  );
}
