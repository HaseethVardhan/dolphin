import { useRef } from 'react';
import { ScrollView, type ScrollViewInstance, Text as NativeText, View } from 'react-native';

import { VoiceBars } from '@/components/call/voice-bars';
import { Button } from '@/components/ui/button';
import { TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { type DictationState, joined } from '@/lib/dictation/session';

interface SpokenTextProps {
  /** What was in the message box before. */
  before: string;
  state: DictationState;
  /** How much room it would like. */
  onHeight: (height: number) => void;
}

/** Takes the place of the message box while the user speaks. What is not finished yet is lighter, and may still change. */
export function SpokenText({ before, state: { phase, text, words }, onHeight }: SpokenTextProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const finished = joined(before, text);
  const isEmpty = !finished.trim() && !words;

  return (
    <ScrollView
      ref={scrollRef}
      className="absolute inset-0"
      onContentSizeChange={(_width, height) => {
        onHeight(height);
        // The newest words are at the end.
        scrollRef.current?.scrollToEnd({ animated: false });
      }}
      showsVerticalScrollIndicator={false}>
      <NativeText className="min-h-10 py-2 pr-3 font-sans text-[16px] leading-6 text-foreground">
        {isEmpty ? (
          <NativeText className="text-soft-foreground">{phase === 'listening' ? 'Listening' : phase === 'starting' ? 'Opening the microphone' : 'Writing it down'}</NativeText>
        ) : (
          <>
            {finished}
            <NativeText className="text-soft-foreground">{joined(finished, words).slice(finished.length)}</NativeText>
          </>
        )}
      </NativeText>
    </ScrollView>
  );
}

/** Shows that the user is heard, or that something is still on its way. */
export function Hearing({ phase, getLevel }: { phase: DictationState['phase']; getLevel: () => number }) {
  return (
    <View className="mb-2.5 mr-2.5 h-5 w-[18px] items-center justify-center">
      {phase === 'listening' ? <VoiceBars getLevel={getLevel} className="bg-foreground" /> : <TravelDot />}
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
