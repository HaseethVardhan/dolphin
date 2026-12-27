import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { type ReactNode, useCallback, useEffect } from 'react';
import { AccessibilityInfo, useWindowDimensions, View } from 'react-native';

import { CallApproval } from '@/components/call/call-approval';
import { useCallClock } from '@/components/call/call-clock';
import { VoiceChips } from '@/components/call/voice-picker';
import { VoiceBars } from '@/components/call/voice-bars';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { Press, Swap, TravelDot } from '@/components/ui/motion';
import { cn, FOCUS_RING, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { CallState } from '@/lib/call/session';
import { useCall } from '@/providers/call-provider';

const KEEP_AWAKE = 'call';
const CARD_WIDTH = 316;
/** A mail has to be read before it is approved. */
const APPROVAL_WIDTH = 368;
const ASKING = {
  title: 'Talk with Dolphin',
  text: 'Your voice goes to Dolphin and to Sarvam AI, which turns it into words. Dolphin remembers what you talked about, but keeps no recording.',
};

/** What the label under Dolphin becomes, or null while there is nothing about a call. */
export function callPillId({ state, isAsking, isTuning, card }: ReturnType<typeof useCall>): string | null {
  if (isAsking) return 'asking';
  if (!state) return null;
  if (state.problem) return 'problem';
  if (state.phase === 'ended') return 'ended';
  if (isTuning) return 'tuning';
  // All of them are one, so that the controls above stay where they are.
  return card ? 'card' : 'call';
}

/** Everything there is to see of a call. The rest of the screen stays as it is, so the user can go on typing. */
export function CallPill() {
  const { state, isAsking, isTuning, session, agree, dismiss, card } = useCall();
  const { width } = useWindowDimensions();
  const isOn = state !== null && state.phase !== 'ended';
  const news = isAsking
    ? ASKING.title
    : (state?.problem?.title ?? (state?.phase === 'reconnecting' ? 'Reconnecting' : null));

  useEffect(() => {
    if (!isOn) return;
    activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {});
    return () => void deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
  }, [isOn]);
  useEffect(() => {
    if (news) AccessibilityInfo.announceForAccessibility(news);
  }, [news]);

  if (isAsking) {
    return (
      <Card {...ASKING}>
        <Button title="Not now" variant="ghost" onPress={dismiss} />
        <Button title="Start call" variant="primary" onPress={agree} />
      </Card>
    );
  }
  if (!state) return null;
  if (state.problem) {
    return (
      <Card title={state.problem.title} text={state.problem.advice}>
        <Button title="Close" variant="ghost" onPress={dismiss} />
        <Button title="Call again" variant="primary" onPress={session.start} />
      </Card>
    );
  }
  if (!isOn) {
    return (
      <View className="h-[34px] justify-center px-4">
        <Text variant="status">Call ended</Text>
      </View>
    );
  }
  if (card && !isTuning) {
    return (
      <View style={{ width: Math.min(APPROVAL_WIDTH, width - 24) }}>
        <Live state={state} />
        <CallApproval card={card} />
      </View>
    );
  }
  if (!isTuning) return <Live state={state} />;
  return (
    <View style={{ width: Math.min(CARD_WIDTH, width - 24) }}>
      <Live state={state} />
      <View className="p-3 pt-1.5">
        <VoiceChips />
      </View>
    </View>
  );
}

function Live({ state: { phase, isMuted, startedAt } }: { state: CallState }) {
  const { session, isTuning, setIsTuning } = useCall();
  const clock = useCallClock(startedAt);
  const getLevel = useCallback(() => {
    const { user, dolphin } = session.levels();
    return Math.max(user, dolphin);
  }, [session]);
  const isWaiting = phase === 'connecting' || phase === 'reconnecting';

  return (
    <View
      accessibilityLabel="Voice call with Dolphin"
      role="group"
      className="h-[46px] flex-row items-center gap-1.5 pl-4 pr-[5px]">
      <View className="w-[18px] items-center">
        {isWaiting || phase === 'thinking' ? (
          <TravelDot />
        ) : (
          <VoiceBars getLevel={getLevel} className={phase === 'speaking' ? 'bg-foreground' : 'bg-control'} />
        )}
      </View>
      <Text variant="label" className="mr-1 min-w-[42px] grow tabular-nums">
        {phase === 'connecting' ? 'Calling' : phase === 'reconnecting' ? 'Reconnecting' : clock}
      </Text>
      <Control
        icon="sliders"
        label="Voice"
        surface={isTuning ? 'bg-primary web:hover:bg-primary-hover' : 'bg-muted web:hover:bg-accent'}
        tone={isTuning ? 'text-primary-foreground' : 'text-foreground'}
        isOn={isTuning}
        onPress={() => setIsTuning(!isTuning)}
      />
      <Control
        icon={isMuted ? 'micOff' : 'mic'}
        label={isMuted ? 'Unmute' : 'Mute'}
        surface={isMuted ? 'bg-primary web:hover:bg-primary-hover' : 'bg-muted web:hover:bg-accent'}
        tone={isMuted ? 'text-primary-foreground' : 'text-foreground'}
        onPress={() => session.setMuted(!isMuted)}
      />
      <Control
        icon="hangUp"
        label="End call"
        surface="bg-destructive"
        tone="text-background"
        onPress={session.hangUp}
      />
    </View>
  );
}

interface ControlProps {
  icon: IconName;
  label: string;
  surface: string;
  tone: string;
  isOn?: boolean;
  onPress: () => void;
}

function Control({ icon, label, surface, tone, isOn, onPress }: ControlProps) {
  return (
    <Press
      accessibilityLabel={label}
      accessibilityRole="button"
      // Phones read out the first of these, and browsers the second.
      accessibilityState={isOn === undefined ? undefined : { selected: isOn }}
      aria-pressed={isOn}
      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
      onPress={onPress}
      pressedScale={0.92}
      className={cn('rounded-full', FOCUS_RING)}
      surfaceClassName={cn('h-9 w-11 items-center justify-center rounded-full', surface, HOVER)}>
      <Swap id={icon}>
        <Icon name={icon} size={18} className={tone} />
      </Swap>
    </Press>
  );
}

function Card({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  const { width } = useWindowDimensions();

  return (
    // Browsers read it out when it appears. The announcement above is only for phones.
    <View
      accessibilityLabel={title}
      role="alert"
      className="gap-1 p-4 pb-3"
      style={{ width: Math.min(CARD_WIDTH, width - 24) }}>
      <Text variant="title">{title}</Text>
      {text ? (
        <Text variant="small" tone="soft">
          {text}
        </Text>
      ) : null}
      <View className="flex-row justify-end gap-2 pt-2.5">{children}</View>
    </View>
  );
}
