import { useEffect, useRef, useState } from 'react';
import { ScrollView, type ScrollViewInstance, Text as NativeText, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { VoiceBars } from '@/components/call/voice-bars';
import { FadeIn } from '@/components/chat/fade-in';
import { FlowingWords } from '@/components/chat/flowing-words';
import { VoiceWave } from '@/components/chat/voice-wave';
import { Button } from '@/components/ui/button';
import { EASE_OUT, TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { flowOn, startFlow } from '@/lib/dictation/flow';
import { type DictationPhase, type DictationState, joined } from '@/lib/dictation/session';

/** Most microphones are open before anybody has read that. */
const STARTING_AFTER_MS = 400;
/** Quick, because the first word comes in where it says what it does. */
const WAVE_FADES_MS = 110;

const STATUS: Record<DictationPhase, string> = {
  starting: 'Opening the microphone',
  listening: 'Listening',
  finishing: 'Writing it down',
};

interface SpokenTextProps {
  /** What was in the message box before. */
  before: string;
  state: DictationState;
  /** How much room there is at most. */
  mostHeight: number;
  /** How much room it would like. */
  onHeight: (height: number) => void;
  getLevel: () => number;
}

/**
 * Takes the place of the message box while the user speaks. Until there are words their voice runs through it as a wave, and
 * then the words flow in from the same side. Its text stands exactly where that of the message box does.
 */
export function SpokenText({ before, state: { phase, text, words }, mostHeight, onHeight, getLevel }: SpokenTextProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const finished = joined(before, text);
  const pending = joined(finished, words).slice(finished.length);
  const [flow, setFlow] = useState(() => startFlow(finished));
  if (flow.finished !== finished || flow.pending !== pending) setFlow(flowOn(flow, finished, pending));
  const isEmpty = !finished.trim() && !pending.trim();

  return (
    <>
      <ScrollView
        ref={scrollRef}
        className="absolute inset-0"
        onContentSizeChange={(_width, height) => {
          onHeight(height);
          // Until then the box grows with the text, and nothing in it has to move.
          if (height > mostHeight) scrollRef.current?.scrollToEnd({ animated: true });
        }}
        showsVerticalScrollIndicator={false}>
        <NativeText className="min-h-10 py-2 pr-3 font-sans text-[16px] leading-6 text-foreground">
          {flow.settled}
          <FlowingWords words={flow.words} />
        </NativeText>
      </ScrollView>
      <Listening phase={phase} isShown={isEmpty} getLevel={getLevel} />
    </>
  );
}

interface ListeningProps {
  phase: DictationPhase;
  /** There are no words yet. */
  isShown: boolean;
  getLevel: () => number;
}

/** What it does while there are no words, and the voice of the user on its way through the line. */
function Listening({ phase, isShown, getLevel }: ListeningProps) {
  const isMotionReduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  // The words come in while it fades out, and it may only stop after that.
  const [isGone, setIsGone] = useState(!isShown);
  if (isShown && isGone) setIsGone(false);
  useEffect(() => {
    if (isShown) return;
    const timer = setTimeout(() => setIsGone(true), WAVE_FADES_MS);
    return () => clearTimeout(timer);
  }, [isShown]);

  return (
    <Animated.View
      aria-hidden={!isShown}
      pointerEvents="none"
      style={[
        { position: 'absolute', left: 0, right: 0, bottom: 0, height: 40, flexDirection: 'row', alignItems: 'center' },
        { opacity: isShown ? 1 : 0 },
        { transitionProperty: 'opacity', transitionDuration: `${WAVE_FADES_MS}ms`, transitionTimingFunction: EASE_OUT },
      ]}>
      <FadeIn key={phase} delay={phase === 'starting' ? STARTING_AFTER_MS : 0}>
        <NativeText numberOfLines={1} className="font-sans text-[16px] leading-6 text-soft-foreground">
          {STATUS[phase]}
        </NativeText>
      </FadeIn>
      <View className="ml-3 h-6 flex-1 overflow-hidden" onLayout={({ nativeEvent }) => setWidth(Math.floor(nativeEvent.layout.width))}>
        {width > 0 && !isMotionReduced && !isGone ? <VoiceWave width={width} getLevel={getLevel} isRunning={!isGone} /> : null}
      </View>
    </Animated.View>
  );
}

/** Shows that the user is heard, or that something is still on its way. As wide as the button that was there. */
export function Hearing({ phase, getLevel }: { phase: DictationPhase; getLevel: () => number }) {
  return (
    <View className="my-0.5 mr-1 h-9 w-9 items-center justify-center">
      <FadeIn key={phase === 'listening' ? 'hears' : 'waits'}>
        {phase === 'listening' ? <VoiceBars getLevel={getLevel} className="bg-foreground" /> : <TravelDot />}
      </FadeIn>
    </View>
  );
}

/** Before the first time, because the user has to know where their voice goes. */
export function DictationQuestion({ onAgree, onDismiss }: { onAgree: () => void; onDismiss: () => void }) {
  return (
    <View accessibilityLabel="Speak your message" role="alert" className="gap-1 px-4 pb-1.5 pt-3.5">
      <Text variant="title">Speak your message</Text>
      <Text variant="small" tone="soft">
        Your voice goes to Dolphin and to Sarvam AI, which writes down what you say. Dolphin keeps no recording. You can
        change the text before you send it.
      </Text>
      <View className="flex-row justify-end gap-2 pt-2.5">
        <Button title="Not now" variant="ghost" onPress={onDismiss} />
        <Button title="Start speaking" variant="primary" onPress={onAgree} />
      </View>
    </View>
  );
}
