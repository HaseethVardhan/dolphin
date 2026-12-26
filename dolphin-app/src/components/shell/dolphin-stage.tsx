import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CallPill, callPillId } from '@/components/call/call-pill';
import { heightOf } from '@/components/dolphin/body';
import { Dolphin } from '@/components/dolphin/dolphin';
import type { Mood } from '@/components/dolphin/swim';
import { Fade } from '@/components/ui/fade';
import { Morph } from '@/components/ui/morph';
import { Press, Swap } from '@/components/ui/motion';
import { cn, FOCUS_RING } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { CallPhase } from '@/lib/call/session';
import type { ReplyStatus } from '@/lib/chat/types';
import { useCall } from '@/providers/call-provider';
import { useMood, useNews } from '@/providers/chat-provider';

const LABEL_HEIGHT = 24;
/** The name stands where the water would be, so Dolphin dives in behind it. */
const OVERLAP = 12;

/** A phone is held closer but shows everything smaller, so there Dolphin is bigger and bolder. */
const ON_PHONE = { width: 120, dot: 1.3 };
const ON_DESK = { width: 104, dot: 1 };

function useDolphinSize() {
  const { width, height } = useWindowDimensions();
  const size = Math.min(width, height) < 600 ? ON_PHONE : ON_DESK;
  return { ...size, height: Math.round(heightOf(size.width, size.dot)) };
}

/** How much room to leave at the top of a screen, so that nothing starts behind Dolphin. */
export function useStageHeight(): number {
  const insets = useSafeAreaInsets();
  return insets.top + useDolphinSize().height - OVERLAP + LABEL_HEIGHT + 12;
}

const OUTCOMES: Partial<Record<ReplyStatus, string>> = {
  finished: 'Your reply is ready',
  failed: 'Could not reply',
  paused: 'Paused',
};

/**
 * Dolphin goes on while the user looks at another screen, and its name says how far it is there. It
 * stays until they are back in the chat, where the reply itself says it.
 */
function useNewsFromChat(): string | null {
  const isInChat = usePathname() === '/chat';
  const { activity, status } = useNews();
  const [hasNews, setHasNews] = useState(false);
  const shouldHaveNews = !isInChat && (hasNews || activity !== null);
  if (hasNews !== shouldHaveNews) setHasNews(shouldHaveNews);

  return shouldHaveNews ? (activity ?? (status && OUTCOMES[status]) ?? null) : null;
}

const CALL_MOODS: Record<CallPhase, Mood> = {
  connecting: 'listening',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'writing',
  reconnecting: 'lost',
  ended: 'idle',
};

/** Dolphin, at the top of every screen. What scrolls behind it fades away. */
export function DolphinStage() {
  const insets = useSafeAreaInsets();
  const size = useDolphinSize();
  const stageHeight = useStageHeight();
  const chatMood = useMood();
  const news = useNewsFromChat();
  const router = useRouter();
  const call = useCall();
  const phase = call.state?.phase;
  const pillId = callPillId(call);
  const [tricks, setTricks] = useState(0);
  const isSpeaking = phase === 'speaking';

  function handlePress() {
    // For when speaking is not enough, or not possible.
    if (isSpeaking) call.session.cutIn();
    else if (news && !pillId) router.navigate('/chat');
    else setTricks((count) => count + 1);
  }

  return (
    <View className="absolute inset-x-0 top-0 z-20 items-center" pointerEvents="box-none">
      <Fade
        to="top"
        solid={58}
        className="absolute inset-x-0 top-0"
        style={{ height: stageHeight + 20 }}
      />
      <View className="items-center" pointerEvents="box-none" style={{ paddingTop: insets.top + 2 }}>
        <Press
          accessibilityHint={
            isSpeaking
              ? 'Stops it, so that you can speak'
              : news
                ? 'Goes back to your chat'
                : 'Does a trick'
          }
          accessibilityLabel={news ? `Dolphin. ${news}` : 'Dolphin'}
          accessibilityRole="button"
          onPress={handlePress}
          pressedScale={0.96}
          className={cn('rounded-3xl', FOCUS_RING)}
          surfaceClassName="items-center">
          <Dolphin
            width={size.width}
            dot={size.dot}
            mood={phase && phase !== 'ended' ? CALL_MOODS[phase] : chatMood}
            tricks={tricks}
          />
        </Press>
        {/* It grows downwards over the screen, so nothing below has to move. */}
        <View
          className="items-center"
          pointerEvents="box-none"
          style={{ marginTop: -OVERLAP }}>
          <Morph
            id={pillId ?? 'label'}
            className={cn('border-border bg-card', pillId && 'shadow-dock')}>
            {pillId ? (
              <CallPill />
            ) : (
              <Pressable accessible={false} tabIndex={-1} onPress={handlePress}>
                <View className="justify-center px-3" style={{ height: LABEL_HEIGHT - 2 }}>
                  <Swap id={news ?? 'name'}>
                    <Text variant="status" numberOfLines={1}>
                      {news ?? 'Dolphin'}
                    </Text>
                  </Swap>
                </View>
              </Pressable>
            )}
          </Morph>
        </View>
      </View>
    </View>
  );
}
