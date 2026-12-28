import type { User } from '@supabase/supabase-js';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type TextInstance,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VoiceList } from '@/components/call/voice-picker';
import { Dolphin } from '@/components/dolphin/dolphin';
import { PageTitle } from '@/components/page-title';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Appear } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { AgreementNote } from '@/components/welcome/agreement-note';
import { StepDashes } from '@/components/welcome/step-dashes';
import { askForAccess, IS_ASKED_AT_WELCOME } from '@/lib/notifications/device';
import { setPreference } from '@/lib/preferences';
import { firstNameOf, LONGEST_NAME, saveName } from '@/lib/welcome';

type Step = 'hello' | 'name' | 'voice' | 'alerts';

const STEPS: Step[] = IS_ASKED_AT_WELCOME ? ['hello', 'name', 'voice', 'alerts'] : ['hello', 'name', 'voice'];

const WORDS: Record<Step, { title: string; detail: string }> = {
  hello: {
    title: 'Meet Dolphin',
    detail: 'Hand over a task and get back the work. Type it or say it, in any language.',
  },
  name: { title: 'What’s your name?', detail: 'So Dolphin knows what to call you.' },
  voice: { title: 'Pick a voice', detail: 'You can call Dolphin too. Tap a voice to hear it.' },
  alerts: {
    title: 'Never miss a reminder',
    detail: 'Dolphin can tell you when something is due, also while the app is closed.',
  },
};

/** The first minute: who Dolphin is, and the few things that are nicer to settle before the first task. */
export function Welcome({ user, onAgree }: { user: User; onAgree: () => void }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const [index, setIndex] = useState(0);
  const [name, setName] = useState(() => firstNameOf(user));
  const [savedName, setSavedName] = useState('');
  const [error, setError] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);
  const step = STEPS[index];
  const { title, detail } = WORDS[step];

  function goTo(next: number, callMe = savedName) {
    if (next < STEPS.length) return setIndex(next);
    if (pathname !== '/chat') router.replace('/chat');
    setPreference('welcomed', { userId: user.id, name: callMe });
  }

  async function keepName() {
    const callMe = name.trim().replace(/\s+/g, ' ');
    if (!callMe || isBusy) return;
    setError(undefined);
    setIsBusy(true);
    try {
      await saveName(user.id, callMe);
      setSavedName(callMe);
      goTo(index + 1, callMe);
    } catch {
      setError('It could not be saved. Try again, or skip it for now.');
    }
    setIsBusy(false);
  }

  async function turnOnAlerts() {
    setIsBusy(true);
    await askForAccess().catch(console.warn);
    setPreference('wantsNotifications', true);
    goTo(index + 1);
  }

  const goBack = useEffectEvent(() => {
    if (index === 0) return false;
    if (!isBusy) setIndex(index - 1);
    return true;
  });
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => back.remove();
  }, []);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      className="flex-1 bg-background">
      <PageTitle>Welcome · Dolphin</PageTitle>
      <ScrollView
        contentContainerClassName="grow px-5"
        contentContainerStyle={{
          paddingTop: insets.top,
          paddingLeft: insets.left + 20,
          paddingRight: insets.right + 20,
          paddingBottom: Math.max(insets.bottom, 16) + 8,
        }}
        keyboardShouldPersistTaps="handled">
        <View className="h-16 flex-row items-center justify-center">
          {index > 0 ? (
            <>
              <View className="absolute -left-3">
                <Button
                  title="Back"
                  variant="ghost"
                  disabled={isBusy}
                  onPress={() => setIndex(index - 1)}
                />
              </View>
              <StepDashes at={index} of={STEPS.length} />
            </>
          ) : null}
        </View>
        {/* On a phone the button is at the bottom, where the thumb is. */}
        <View
          role="main"
          className="w-full max-w-[360px] grow gap-8 self-center md:justify-center md:pb-16">
          <View className="grow justify-center gap-8 md:grow-0">
            <View className="items-center gap-5">
              <Dolphin width={148} dot={1.2} mood="idle" tricks={index} />
              <Appear key={step} className="items-center gap-2">
                <Heading isFocused={index > 0 && step !== 'name'}>{title}</Heading>
                <Text tone="soft" className="text-center web:text-balance">
                  {detail}
                </Text>
              </Appear>
            </View>
            {step === 'name' ? (
              <Appear delay={60}>
                <Field
                  autoCapitalize="words"
                  autoComplete="given-name"
                  autoFocus
                  editable={!isBusy}
                  enterKeyHint="next"
                  error={error}
                  label="Your name"
                  maxLength={LONGEST_NAME}
                  onChangeText={setName}
                  onSubmitEditing={() => void keepName()}
                  textContentType="givenName"
                  value={name}
                />
              </Appear>
            ) : null}
            {step === 'voice' ? (
              <Appear delay={60} className="rounded-[20px] border border-border bg-card p-4">
                <VoiceList />
              </Appear>
            ) : null}
          </View>
          <View className="gap-2">
            {step === 'name' ? (
              <Button
                title="Continue"
                variant="primary"
                size="field"
                busyTitle={isBusy ? 'Saving…' : undefined}
                disabled={!name.trim()}
                onPress={() => void keepName()}
              />
            ) : step === 'alerts' ? (
              <Button
                title="Turn on notifications"
                variant="primary"
                size="field"
                disabled={isBusy}
                onPress={() => void turnOnAlerts()}
              />
            ) : (
              <Button
                title={step === 'hello' ? 'Get started' : 'Continue'}
                variant="primary"
                size="field"
                onPress={() => {
                  if (step === 'hello') onAgree();
                  goTo(index + 1);
                }}
              />
            )}
            {step === 'hello' ? <AgreementNote className="pt-2 text-center web:text-balance" /> : null}
            {step === 'name' || step === 'alerts' ? (
              <Button
                title={step === 'name' ? 'Skip' : 'Not now'}
                variant="ghost"
                size="field"
                disabled={isBusy}
                onPress={() => goTo(index + 1)}
              />
            ) : null}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Reads itself out when a new step comes, because the button that was pressed says nothing about it. */
function Heading({ isFocused, children }: { isFocused: boolean; children: string }) {
  const ref = useRef<TextInstance>(null);

  useEffect(() => {
    if (!isFocused) return;
    // On the web it is the element itself.
    const element = ref.current as unknown as HTMLElement | null;
    if (Platform.OS === 'web') element?.focus({ preventScroll: true });
    else AccessibilityInfo.announceForAccessibility(children);
  }, [isFocused, children]);

  return (
    <Text
      ref={ref}
      accessibilityRole="header"
      variant="display"
      className="text-center web:outline-none"
      {...(Platform.OS === 'web' && { tabIndex: -1 })}>
      {children}
    </Text>
  );
}
