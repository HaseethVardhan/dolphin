import * as Clipboard from 'expo-clipboard';
import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';

import { ProgressTrail } from '@/components/chat/progress-trail';
import { ResultCardView } from '@/components/chat/result-card';
import { RichText, toPlainText } from '@/components/chat/rich-text';
import { Alert } from '@/components/ui/alert';
import { Button, IconButton } from '@/components/ui/button';
import { Appear } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import type { AgentStep, AssistantMessage, ResultCard, UserMessage } from '@/lib/chat/types';

const THINKING: AgentStep = { id: 'thinking', label: 'Thinking', status: 'running' };
const COPIED_MS = 1500;

export const UserMessageView = memo(function UserMessageView({
  message,
}: {
  message: UserMessage;
}) {
  return (
    <Appear>
      <View
        aria-label="You"
        role="article"
        className="max-w-[85%] self-end rounded-2xl bg-accent px-4 py-2.5">
        <Text selectable className="web:wrap-anywhere">
          {message.text}
        </Text>
      </View>
    </Appear>
  );
});

interface AssistantMessageViewProps {
  message: AssistantMessage;
  isLatest: boolean;
  onRetry: (replyId: string) => void;
  onChangeCard: (replyId: string, card: ResultCard) => void;
}

export const AssistantMessageView = memo(function AssistantMessageView({
  message,
  isLatest,
  onRetry,
  onChangeCard,
}: AssistantMessageViewProps) {
  const { id, status, steps, text, card, error } = message;
  const isThinking = status === 'working' && steps.length === 0 && !text;
  const retry = () => onRetry(id);

  return (
    <Appear>
      <View aria-label="Dolphin" role="article" className="gap-3.5">
        {isThinking || steps.length > 0 ? (
          <ProgressTrail steps={isThinking ? [THINKING] : steps} isWorking={status === 'working'} />
        ) : null}
        {text ? <RichText text={text} /> : null}
        {card ? (
          <ResultCardView card={card} onChange={(nextCard) => onChangeCard(id, nextCard)} />
        ) : null}
        {status === 'failed' ? (
          <View className="max-w-[520px]">
            <Alert
              tone="destructive"
              message={error ?? { title: 'Dolphin could not reply' }}
              action={<Button title="Try again" icon="retry" onPress={retry} />}
            />
          </View>
        ) : null}
        {status === 'stopped' ? (
          <Text variant="small" tone="soft">
            Stopped
          </Text>
        ) : null}
        {status === 'finished' || status === 'stopped' ? (
          <View className="-ml-2.5 -mt-1.5 flex-row">
            {text ? <CopyButton text={text} /> : null}
            {isLatest ? <IconButton icon="retry" label="Try again" onPress={retry} /> : null}
          </View>
        ) : null}
      </View>
    </Appear>
  );
});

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
      onPress={async () => {
        setIsCopied(await Clipboard.setStringAsync(toPlainText(text)));
      }}
    />
  );
}
