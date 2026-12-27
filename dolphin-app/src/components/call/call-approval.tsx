import { useEffect } from 'react';
import { AccessibilityInfo, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Answer, Hint, Question } from '@/components/chat/approval-card';
import { FadeIn } from '@/components/chat/fade-in';
import { Icon } from '@/components/ui/icon';
import { Swap, TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import type { CallCard } from '@/hooks/use-call-card';
import { approvalLabelsOf } from '@/lib/chat/labels';
import type { Approval } from '@/lib/chat/types';

/** Dolphin and the row of the call above it, the buttons below it, and the message box under all of that. */
const AROUND = 380;
/** The hint is in two lines at most as a rule. */
const HINT = 52;
const LEAST_HEIGHT = 96;

/** What Dolphin asks for during a call, or what came of it, right under the controls of the call. */
export function CallApproval({ card }: { card: CallCard }) {
  return (
    <View>
      <View className="mx-3.5 h-px bg-border" />
      <FadeIn key={`${card.is} ${card.approval.id}`}>
        {card.is === 'asking' ? <Asking {...card} /> : <Decided approval={card.approval} />}
      </FadeIn>
    </View>
  );
}

function Asking({ approval, more, decide }: Extract<CallCard, { is: 'asking' }>) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { app, card, scope } = approval;
  const title = card?.title;

  useEffect(() => {
    if (title) AccessibilityInfo.announceForAccessibility(title);
  }, [title]);

  if (!card) return null;
  return (
    <View aria-label={card.title} role="group">
      {/* However long it is, all of it can be read and the buttons stay in sight. */}
      <ScrollView
        className="grow-0"
        contentContainerClassName="gap-3.5 px-3.5 pb-1 pt-3.5"
        style={{ maxHeight: Math.max(LEAST_HEIGHT, height - insets.top - insets.bottom - AROUND - (card.hint ? HINT : 0)) }}>
        <Question approval={approval} card={card} more={more} isWhole />
      </ScrollView>
      <View className="gap-3 p-3.5 pt-3">
        <Hint card={card} />
        <Answer appName={app.name} scope={scope} onDecide={decide} isInCall />
      </View>
    </View>
  );
}

function Decided({ approval }: { approval: Approval }) {
  const { what } = approvalLabelsOf(approval);
  const { status, outcome } = approval;
  const state = outcome ?? status;
  const mark =
    outcome === 'failed'
      ? ({ icon: 'alert', tone: 'text-warning' } as const)
      : status === 'approved'
        ? ({ icon: 'check', tone: 'text-success' } as const)
        : ({ icon: 'minus', tone: 'text-control' } as const);

  return (
    <View role="status" aria-label={what} className="h-11 flex-row items-center gap-2 px-4">
      <View className="w-[18px] items-center">
        <Swap id={state}>
          {outcome === 'running' ? <TravelDot /> : <Icon name={mark.icon} size={16} className={mark.tone} />}
        </Swap>
      </View>
      <Text variant="label" numberOfLines={1} className="min-w-0 flex-1">
        {what}
      </Text>
    </View>
  );
}
