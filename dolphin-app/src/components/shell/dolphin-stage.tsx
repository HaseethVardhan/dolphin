import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { heightOf } from '@/components/dolphin/body';
import { Dolphin } from '@/components/dolphin/dolphin';
import { Fade } from '@/components/ui/fade';
import { Press } from '@/components/ui/motion';
import { cn, FOCUS_RING } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { useMood } from '@/providers/chat-provider';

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

/** Dolphin, at the top of every screen. What scrolls behind it fades away. */
export function DolphinStage() {
  const insets = useSafeAreaInsets();
  const size = useDolphinSize();
  const stageHeight = useStageHeight();
  const mood = useMood();
  const [tricks, setTricks] = useState(0);

  return (
    <View className="absolute inset-x-0 top-0 z-20 items-center" pointerEvents="box-none">
      <Fade
        to="top"
        solid={58}
        className="absolute inset-x-0 top-0"
        style={{ height: stageHeight + 20 }}
      />
      <View style={{ paddingTop: insets.top + 2 }}>
        <Press
          accessibilityHint="Does a trick"
          accessibilityLabel="Dolphin"
          accessibilityRole="button"
          onPress={() => setTricks((count) => count + 1)}
          pressedScale={0.96}
          className={cn('rounded-3xl', FOCUS_RING)}
          surfaceClassName="items-center">
          <Dolphin width={size.width} dot={size.dot} mood={mood} tricks={tricks} />
          <View
            className="justify-center rounded-full border border-border bg-card px-3"
            style={{ height: LABEL_HEIGHT, marginTop: -OVERLAP }}>
            <Text variant="status">Dolphin</Text>
          </View>
        </Press>
      </View>
    </View>
  );
}
