import { type ReactNode, useMemo, useState } from 'react';
import { View } from 'react-native';

import { Activity } from '@/components/chat/activity';
import { AfterCascade, CascadeContext } from '@/components/chat/after-cascade';
import { Approvals } from '@/components/chat/approval-card';
import { ReplyBubble } from '@/components/chat/reply-bubble';
import { useSeated } from '@/hooks/use-seated';
import { BubbleReader } from '@/lib/chat/bubbles';
import { Cascade } from '@/lib/chat/cascade';
import { activityOf } from '@/lib/chat/labels';
import type { AssistantMessage, Decision } from '@/lib/chat/types';

/** After a bubble it takes a moment until it is clear that the next one needs time. */
const PAUSE_MS = 450;

interface ReplyProps {
  message: Pick<AssistantMessage, 'status' | 'steps' | 'text' | 'isRetrying' | 'approvals'>;
  isConnectionLost?: boolean;
  surface?: 'background' | 'card';
  onDecide?: (approvalId: string, decision: Decision) => void;
  /** What it asks stands in the call at the top. */
  isInCall?: boolean;
  /** Stands beside the last bubble, or under it, once Dolphin is done. */
  tray?: ReactNode;
  /** Comes after everything, once Dolphin is done. */
  children?: ReactNode;
}

/** What Dolphin says, bubble by bubble, and under it what it is doing. */
export function Reply({ message, isConnectionLost = false, surface, onDecide, isInCall, tray, children }: ReplyProps) {
  const { status, steps, text, approvals = [] } = message;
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

  const shown = bubbles.slice(0, seated);
  // What was asked stands where it was asked: after what Dolphin had said by then, and before what came of it.
  const askedBetween = (from: number, to: number) => {
    const asked = approvals.filter(({ at }) => at > from && at <= to);
    return asked.length > 0 ? [<Approvals key={asked[0].id} approvals={asked} onDecide={onDecide} isInCall={isInCall} />] : [];
  };
  // One flat list, so that nothing comes in again when a bubble takes its place after it.
  const said = shown.flatMap(({ at, kind, text, isWhole }, index) => [
    ...askedBetween(shown[index - 1]?.at ?? -1, at),
    <ReplyBubble
      key={at}
      kind={kind}
      text={text}
      isWhole={isWhole}
      isLast={isDone && index === seated - 1}
      cascade={index >= settled ? cascade : null}>
      {isDone && index === seated - 1 ? tray : null}
    </ReplyBubble>,
  ]);

  return (
    <CascadeContext value={cascade}>
      <View className="gap-1">
        {[...said, ...askedBetween(shown.at(-1)?.at ?? -1, Infinity)]}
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
