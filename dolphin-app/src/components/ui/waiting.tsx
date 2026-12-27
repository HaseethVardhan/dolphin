import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';

const LONG_MS = 4_000;

/** Stands where something will be. It says so in words once that takes long, and at once where nothing moves. */
export function Waiting({ label }: { label: string }) {
  const isMotionReduced = useReducedMotion();
  const [isLong, setIsLong] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsLong(true), LONG_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View accessibilityLabel={label} className="items-center gap-3">
      {isMotionReduced ? null : <TravelDot />}
      <View accessibilityLiveRegion="polite">
        {isLong ? (
          <Text variant="small" tone="soft" className="text-center">
            Still loading. Your connection may be slow.
          </Text>
        ) : isMotionReduced ? (
          <Text variant="small" tone="soft">
            Loading
          </Text>
        ) : null}
      </View>
    </View>
  );
}
