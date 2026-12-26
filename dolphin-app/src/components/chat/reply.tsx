import { type ReactNode, useMemo, useState } from 'react';
import { View } from 'react-native';

import { Activity } from '@/components/chat/activity';
import { AfterCascade, CascadeContext } from '@/components/chat/after-cascade';
import { ReplyBubble } from '@/components/chat/reply-bubble';
import { useSeated } from '@/hooks/use-seated';
import { BubbleReader } from '@/lib/chat/bubbles';
import { Cascade } from '@/lib/chat/cascade';
import { activityOf } from '@/lib/chat/labels';
import type { AssistantMessage } from '@/lib/chat/types';

/** After a bubble it takes a moment until it is clear that the next one needs time. */
const PAUSE_MS = 450;

interface ReplyProps {
  message: Pick<AssistantMessage, 'status' | 'steps' | 'text' | 'isRetrying'>;
  isConnectionLost?: boolean;
  surface?: 'background' | 'card';
  /** Stands beside the last bubble, or under it, once Dolphin is done. */
  tray?: ReactNode;
  /** Comes after everything, once Dolphin is done. */
  children?: ReactNode;
}

/** What Dolphin says, bubble by bubble, and under it what it is doing. */
export function Reply({ message, isConnectionLost = false, surface, tray, children }: ReplyProps) {
  const { status, steps, text } = message;
  const isWritten = status !== 'working';
  const [reader] = useState(() => new BubbleReader());
  const [cascade] = useState(() => new Cascade());
  const bubbles = useMemo(
    () =>
      reader.read(
        text,
        steps.map(({ at }) => at),
        status === 'finished' ? 'complete' : isWritten ? 'cut-off' : 'growing',
      ),
    [reader, text, steps, status, isWritten],
  );
  const { seated, settled, isMakingRoom } = useSeated(bubbles, isWritten);
  const isDone = isWritten && seated === bubbles.length;
  const next = bubbles[seated] ?? (bubbles.at(-1)?.isWhole ? undefined : bubbles.at(-1));

  return (
    <CascadeContext value={cascade}>
      <View className="gap-1">
        {bubbles.slice(0, seated).map(({ at, kind, text, isWhole }, index) => (
          <ReplyBubble
            key={at}
            kind={kind}
            text={text}
            isWhole={isWhole}
            isLast={isDone && index === seated - 1}
            cascade={index >= settled ? cascade : null}>
            {isDone && index === seated - 1 ? tray : null}
          </ReplyBubble>
        ))}
      </View>
      {isDone ? (
        <AfterCascade>{children}</AfterCascade>
      ) : (
        <AfterCascade key={seated} pause={seated > settled ? PAUSE_MS : 0}>
          <Activity
            label={activityOf(message, next?.kind ?? null, isConnectionLost)}
            isLeaving={isMakingRoom}
            surface={surface}
          />
        </AfterCascade>
      )}
    </CascadeContext>
  );
}
