import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ProgressTrail } from '@/components/chat/progress-trail';
import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { RichText, toPlainText } from '@/components/chat/rich-text';
import { TakeOff } from '@/components/chat/take-off';
import { Alert } from '@/components/ui/alert';
import { Button, IconButton, TextLink } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { REPLY_FAILURES } from '@/lib/chat/errors';
import { activityOf, toAgentStep } from '@/lib/chat/labels';
import type { ChatSession } from '@/lib/chat/session';
import type { AssistantMessage, UserMessage } from '@/lib/chat/types';

const COPIED_MS = 1500;

interface UserMessageViewProps {
  message: UserMessage;
  session: ChatSession;
  /** See `TakeOff`. */
  getDrop: () => number;
}

export function UserMessageView({ message, session, getDrop }: UserMessageViewProps) {
  // Only a message that is on its way now, not one that was there when the chat opened.
  const [isJustSent] = useState(message.delivery === 'sending');
  const words = (
    <View aria-label="You" role="article" className="px-4 py-2.5">
      <Text selectable className="web:wrap-anywhere">
        {message.text}
      </Text>
    </View>
  );

  return (
    <View className="gap-1.5">
      {isJustSent ? (
        <TakeOff getDrop={getDrop}>{words}</TakeOff>
      ) : (
        <Appear className={cn(BUBBLE_PLACE, BUBBLE)}>{words}</Appear>
      )}
      {message.delivery === 'failed' ? (
        <View accessibilityRole="alert" className="flex-row items-center gap-2 self-end">
          <Icon name="alert" size={14} className="text-destructive" />
          <Text variant="small" tone="destructive">
            Not sent
          </Text>
          <TextLink title="Send again" onPress={() => session.sendAgain(message.id)} />
        </View>
      ) : null}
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
  const isWorking = status === 'working';
  const activity = activityOf(message, isConnectionLost);
  const steps = message.steps.map(toAgentStep);
  const trail = activity && !text ? [...steps, activity] : steps;
  // Lets the message it answers land first.
  const [delay] = useState(isWorking && !text ? 320 : 0);

  return (
    <Appear delay={delay}>
      <View aria-label="Dolphin" role="article" className="group gap-3.5">
        {trail.length > 0 ? <ProgressTrail steps={trail} isWorking={isWorking} /> : null}
        {text ? <RichText text={text} /> : null}
        {activity && text ? <ProgressTrail steps={[activity]} isWorking /> : null}
        {status === 'failed' ? (
          <View className="max-w-[520px]">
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
        {status === 'working' || status === 'failed' ? null : (
          <View
            className={cn('-ml-2 -mt-2 h-8 flex-row items-center', !isLatest && 'quiet-controls')}>
            {text ? <CopyButton text={text} /> : null}
            {isLatest ? (
              <IconButton
                icon="retry"
                label="Write another reply"
                size="sm"
                onPress={session.retry}
              />
            ) : null}
            {status === 'finished' ? null : (
              <Text variant="small" tone="soft" className="ml-2">
                {status === 'paused' ? 'Paused' : 'Stopped'}
              </Text>
            )}
            {isLatest && status === 'finished' ? (
              <Text variant="note" tone="soft" className="ml-auto">
                Dolphin can make mistakes
              </Text>
            ) : null}
          </View>
        )}
      </View>
    </Appear>
  );
}

function CopyButton({ text }: { text: string }) {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) {
      return;
    }
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  return (
    <IconButton
      icon={isCopied ? 'check' : 'copy'}
      label={isCopied ? 'Copied' : 'Copy reply'}
      size="sm"
      onPress={async () => {
        setIsCopied(await Clipboard.setStringAsync(toPlainText(text)));
      }}
    />
  );
}
