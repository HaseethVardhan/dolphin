import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { MessageFiles } from '@/components/chat/attachments';
import { CallCard } from '@/components/chat/call-card';
import { Reply } from '@/components/chat/reply';
import { ReplyTray, StepList } from '@/components/chat/reply-tray';
import { Report } from '@/components/chat/report';
import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { TakeOff } from '@/components/chat/take-off';
import { Alert } from '@/components/ui/alert';
import { Button, TextLink } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Appear, Reveal } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { REPLY_FAILURES } from '@/lib/chat/errors';
import { toAgentStep } from '@/lib/chat/labels';
import type { ChatSession } from '@/lib/chat/session';
import type { AssistantMessage, UserMessage } from '@/lib/chat/types';
import { toPlainText } from '@/lib/markdown/plain-text';
import { HAS_TOUCH } from '@/lib/touch';
import { useIsOnCall } from '@/providers/call-provider';

interface UserMessageViewProps {
  message: UserMessage;
  session: ChatSession;
  /** See `TakeOff`. */
  getDrop: () => number;
  /** Gives a message that did not get through back to the message box. */
  onEdit: (id: string) => void;
}

export function UserMessageView({ message, session, getDrop, onEdit }: UserMessageViewProps) {
  // Only a message that is on its way now, not one that was there when the chat opened.
  const [isJustSent] = useState(message.delivery === 'sending');
  if (message.call) return <CallCard call={message.call} />;

  const { text, attachments = [] } = message;
  const words = (
    <View aria-label="You" role="article">
      {attachments.length > 0 ? (
        <View className={cn('p-1.5', text && 'pb-0')}>
          <MessageFiles files={attachments} />
        </View>
      ) : null}
      {text ? (
        <View className="px-3.5 py-2">
          <Text selectable variant="message" className="web:wrap-anywhere">
            {text}
          </Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View className="gap-1.5">
      {isJustSent ? (
        <TakeOff getDrop={getDrop}>{words}</TakeOff>
      ) : (
        <Appear className={cn(BUBBLE_PLACE, BUBBLE)}>{words}</Appear>
      )}
      {message.delivery && message.delivery !== 'sending' ? (
        <NotSent message={message} session={session} onEdit={onEdit} />
      ) : null}
    </View>
  );
}

/** Says why a message is still here, and offers what can help. */
function NotSent({ message, session, onEdit }: Omit<UserMessageViewProps, 'getDrop'>) {
  const { id, delivery, problem } = message;

  return (
    <View accessibilityRole="alert" className="max-w-[420px] items-end gap-1 self-end">
      <View className="flex-row items-center gap-2">
        <Icon name="alert" size={14} className="text-destructive" />
        <Text variant="small" tone="destructive" className="shrink">
          {problem?.title ?? 'Not sent'}
        </Text>
      </View>
      {problem?.advice ? (
        <Text variant="small" tone="soft" className="text-right">
          {problem.advice}
        </Text>
      ) : null}
      <View className="flex-row gap-4">
        {delivery === 'refused' ? null : (
          <TextLink title="Send again" onPress={() => session.sendAgain(id)} />
        )}
        <TextLink title="Edit" onPress={() => onEdit(id)} />
        <TextLink title="Remove" onPress={() => session.takeBack(id)} />
      </View>
    </View>
  );
}

interface AssistantMessageViewProps {
  message: AssistantMessage;
  isLatest: boolean;
  isConnectionLost: boolean;
  session: ChatSession;
}

export function AssistantMessageView({
  message,
  isLatest,
  isConnectionLost,
  session,
}: AssistantMessageViewProps) {
  const { status, text, failure } = message;
  const isInCall = useIsOnCall();
  const [isPicked, setIsPicked] = useState(false);
  const [isStepsOpen, setIsStepsOpen] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const steps = message.steps.map(toAgentStep);
  const isShown = isLatest || isPicked;
  /** It stopped because the user did not answer what it asked, and that says so itself. */
  const isLeft = message.approvals?.some((one) => one.status === 'cancelled' || one.status === 'expired') ?? false;
  // Lets the message it answers land first.
  const [delay] = useState(status === 'working' && !text ? 420 : 0);

  const tray =
    status === 'failed' || status === 'waiting' || (Platform.OS !== 'web' && !isShown) ? null : (
      <ReplyTray
        getText={text ? () => toPlainText(text) : null}
        onRetry={isLatest && !message.cameByItself ? session.retry : null}
        onSteps={steps.length > 0 ? () => setIsStepsOpen(!isStepsOpen) : null}
        isStepsOpen={isStepsOpen}
        onReport={() => setIsReporting(!isReporting)}
        isReporting={isReporting}
        isWaiting={!isShown}
      />
    );
  const reply = (
    <Reply
      message={message}
      isConnectionLost={isConnectionLost}
      onDecide={(approvalId, decision) => session.decide(message.id, approvalId, decision)}
      isInCall={isInCall}
      tray={tray}>
      <Reveal>{isStepsOpen ? <StepList steps={steps} /> : null}</Reveal>
      <Reveal>
        {isReporting ? <Report onReport={(reason) => session.report(message.id, reason)} /> : null}
      </Reveal>
      {status === 'paused' || (status === 'stopped' && !isLeft) ? (
        <View className="flex-row items-center self-start pl-1.5 pt-0.5">
          <Text variant="note" tone="soft">
            {status === 'paused' ? 'Paused' : 'Stopped'}
          </Text>
          {/* With no bubble there is nothing for the buttons to stand beside. */}
          {text ? null : tray}
        </View>
      ) : null}
      {status === 'failed' ? (
        <View className="max-w-[520px] pt-1">
          <Alert
            tone="destructive"
            message={REPLY_FAILURES[failure ?? 'internal'] ?? REPLY_FAILURES.internal}
            action={
              isLatest ? (
                <Button title="Try again" icon="retry" onPress={session.retry} />
              ) : undefined
            }
          />
        </View>
      ) : null}
    </Reply>
  );

  return (
    <Appear delay={delay}>
      <View aria-label="Dolphin" role="article" className="group">
        {HAS_TOUCH && !isLatest ? (
          <Pressable accessible={false} tabIndex={-1} onPress={() => setIsPicked(!isPicked)}>
            {reply}
          </Pressable>
        ) : (
          reply
        )}
      </View>
    </Appear>
  );
}
