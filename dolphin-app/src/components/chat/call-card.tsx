import { View } from 'react-native';

import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { Icon } from '@/components/ui/icon';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { durationOf } from '@/lib/call/duration';
import type { UserMessage } from '@/lib/chat/types';

/** All that a call leaves in the chat. Dolphin knows what was said in it, so the user can ask. */
export function CallCard({ call: { seconds, isLive } }: { call: NonNullable<UserMessage['call']> }) {
  const length = isLive ? 'Going on now' : durationOf(seconds);

  return (
    <Appear className={cn(BUBBLE_PLACE, BUBBLE)}>
      <View
        accessible
        aria-label={`Voice call. ${length}`}
        role="article"
        className="flex-row items-center gap-3 p-2.5 pr-5">
        <View className="size-9 items-center justify-center rounded-full bg-primary">
          <Icon name="phone" className="text-primary-foreground" />
        </View>
        <View>
          <Text variant="title">Voice call</Text>
          <Text variant="note" tone="soft" className="tabular-nums">
            {length}
          </Text>
        </View>
      </View>
    </Appear>
  );
}
