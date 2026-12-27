import { View } from 'react-native';

import { AfterCascade } from '@/components/chat/after-cascade';
import { IconButton } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { AgentStep } from '@/lib/chat/types';

interface ReplyTrayProps {
  getText: (() => string) | null;
  onRetry: (() => void) | null;
  /** Shows what Dolphin did for this reply. */
  onSteps: (() => void) | null;
  isStepsOpen: boolean;
  onReport: () => void;
  isReporting: boolean;
  /** Stays away on a phone. */
  isWaiting: boolean;
}

/** What can be done with a reply. `global.css` says where it stands. */
export function ReplyTray({
  getText,
  onRetry,
  onSteps,
  isStepsOpen,
  onReport,
  isReporting,
  isWaiting,
}: ReplyTrayProps) {
  return (
    <View className={cn('reply-tray -ml-1.5', isWaiting && 'reply-tray-waits')}>
      <AfterCascade>
        {/* As high as the line it takes the place of, so nothing moves when Dolphin is done. */}
        <View className="h-9 flex-row items-center gap-3 web:pointer-fine:gap-0">
          {getText ? <CopyButton label="Copy reply" getText={getText} /> : null}
          {onSteps ? (
            <IconButton
              icon="tasks"
              label={isStepsOpen ? 'Hide what Dolphin did' : 'Show what Dolphin did'}
              size="sm"
              onPress={onSteps}
            />
          ) : null}
          <IconButton
            icon="flag"
            label={isReporting ? 'Do not report it' : 'Say what was wrong with it'}
            size="sm"
            onPress={onReport}
          />
          {/* Last, away from the one that is used most: the new reply takes the place of this one. */}
          {onRetry ? <IconButton icon="retry" label="Write this again" size="sm" onPress={onRetry} /> : null}
        </View>
      </AfterCascade>
    </View>
  );
}

export function StepList({ steps }: { steps: AgentStep[] }) {
  return (
    <View accessibilityRole="list" className="gap-1.5 pl-1.5 pt-2">
      {steps.map(({ id, status, label }) => (
        <View key={id} role="listitem" className="flex-row items-center gap-2">
          <Icon
            name={status === 'failed' ? 'alert' : 'check'}
            size={14}
            className={status === 'failed' ? 'text-warning' : 'text-control'}
          />
          <Text variant="small" tone="soft" className="shrink">
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}
