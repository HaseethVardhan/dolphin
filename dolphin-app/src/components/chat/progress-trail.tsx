import Check from 'lucide-react-native/icons/check';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import type { AgentStep } from '@/lib/chat/types';

const PULSE = { from: { opacity: 1 }, to: { opacity: 0.35 } };

interface ProgressTrailProps {
  steps: AgentStep[];
  isWorking: boolean;
}

export function ProgressTrail({ steps, isWorking }: ProgressTrailProps) {
  return (
    <View>
      {steps.map((step, index) => (
        <View key={step.id} style={styles.step}>
          {index > 0 ? <ThemedView type="accent" style={styles.line} /> : null}
          <StepMarker
            isDone={step.status === 'done'}
            isPulsing={isWorking && step.status === 'running'}
          />
          <ThemedText
            type="smallRegular"
            themeColor={step.status === 'running' ? 'text' : 'textSecondary'}
            style={styles.label}>
            {step.label}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

function StepMarker({ isDone, isPulsing }: { isDone: boolean; isPulsing: boolean }) {
  const theme = useTheme();
  const isMotionReduced = useReducedMotion();

  if (isDone) {
    return (
      <View style={[styles.marker, { backgroundColor: theme.accent, borderColor: theme.accent }]}>
        <Check color={theme.onAccent} size={10} strokeWidth={3.5} />
      </View>
    );
  }

  return (
    <Animated.View
      style={[
        styles.marker,
        { backgroundColor: theme.background, borderColor: theme.accent },
        isPulsing &&
          !isMotionReduced && {
            animationName: PULSE,
            animationDuration: '800ms',
            animationIterationCount: 'infinite',
            animationDirection: 'alternate',
            animationTimingFunction: 'ease-in-out',
          },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  step: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  line: {
    position: 'absolute',
    left: 7,
    top: -7,
    width: 2,
    height: 14,
  },
  marker: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 1,
  },
});
