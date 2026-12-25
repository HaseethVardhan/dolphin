import { View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Appear, Swap, TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import type { AgentStep } from '@/lib/chat/types';

interface ProgressTrailProps {
  steps: AgentStep[];
  isWorking: boolean;
}

/** Each step is a stop on one line. */
export function ProgressTrail({ steps, isWorking }: ProgressTrailProps) {
  return (
    <View>
      {steps.map((step, index) => (
        <Appear key={step.id} className="min-h-8 flex-row items-center gap-2.5" distance={4}>
          {index > 0 ? (
            <View className="absolute -top-1.5 left-[9.5px] h-3 w-px bg-control" />
          ) : null}
          <Swap id={step.status}>
            <StepMark status={step.status} isMoving={isWorking} />
          </Swap>
          <Text
            variant="small"
            tone={step.status === 'running' ? 'default' : 'soft'}
            className="shrink">
            {step.label}
          </Text>
        </Appear>
      ))}
    </View>
  );
}

function StepMark({ status, isMoving }: { status: AgentStep['status']; isMoving: boolean }) {
  switch (status) {
    case 'done':
      return (
        <View className="size-5 items-center justify-center rounded-full bg-primary">
          <Icon name="check" size={12} className="text-primary-foreground" />
        </View>
      );
    case 'failed':
      return (
        <View className="size-5 items-center justify-center rounded-full bg-destructive-surface">
          <Icon name="close" size={12} className="text-destructive" />
        </View>
      );
    case 'running':
      return (
        <View className="size-5 items-center justify-center">
          {isMoving ? <TravelDot /> : <Icon name="minus" className="text-control" />}
        </View>
      );
  }
}
