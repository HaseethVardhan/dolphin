import * as Clipboard from 'expo-clipboard';
import Check from 'lucide-react-native/icons/check';
import Copy from 'lucide-react-native/icons/copy';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import { memo, type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cubicBezier, useReducedMotion } from 'react-native-reanimated';

import { IconButton, PillButton } from '@/components/chat/controls';
import { ProgressTrail } from '@/components/chat/progress-trail';
import { ResultCardView } from '@/components/chat/result-card';
import { RichText, toPlainText } from '@/components/chat/rich-text';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import type { AgentStep, AssistantMessage, ResultCard, UserMessage } from '@/lib/chat/types';

const RISE = {
  from: { opacity: 0, transform: [{ translateY: 8 }] },
  to: { opacity: 1, transform: [{ translateY: 0 }] },
};
const THINKING: AgentStep = { id: 'thinking', label: 'Thinking', status: 'running' };
const COPIED_MS = 1500;

export const UserMessageView = memo(function UserMessageView({
  message,
}: {
  message: UserMessage;
}) {
  return (
    <Entrance>
      <ThemedView aria-label="You" role="article" type="backgroundElement" style={styles.bubble}>
        <ThemedText selectable style={styles.bubbleText}>
          {message.text}
        </ThemedText>
      </ThemedView>
    </Entrance>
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
    <Entrance>
      <View aria-label="Dolphin" role="article" style={styles.reply}>
        {isThinking || steps.length > 0 ? (
          <ProgressTrail steps={isThinking ? [THINKING] : steps} isWorking={status === 'working'} />
        ) : null}
        {text ? <RichText text={text} /> : null}
        {card ? (
          <ResultCardView card={card} onChange={(nextCard) => onChangeCard(id, nextCard)} />
        ) : null}
        {status === 'failed' ? <FailedNotice message={error} onRetry={retry} /> : null}
        {status === 'stopped' ? (
          <ThemedText type="smallRegular" themeColor="textSecondary">
            Stopped
          </ThemedText>
        ) : null}
        {status === 'finished' || status === 'stopped' ? (
          <View style={styles.actions}>
            {text ? <CopyButton text={text} /> : null}
            {isLatest ? <IconButton icon={RotateCcw} label="Try again" onPress={retry} /> : null}
          </View>
        ) : null}
      </View>
    </Entrance>
  );
});

function Entrance({ children }: { children: ReactNode }) {
  const isMotionReduced = useReducedMotion();

  return (
    <Animated.View
      style={
        !isMotionReduced && {
          animationName: RISE,
          animationDuration: '240ms',
          animationTimingFunction: cubicBezier(0.22, 1, 0.36, 1),
        }
      }>
      {children}
    </Animated.View>
  );
}

function FailedNotice({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <View accessibilityRole="alert" style={styles.failed}>
      <ThemedView type="negative" style={styles.failedDot} />
      <ThemedText type="smallRegular" style={styles.failedText}>
        {message}
      </ThemedText>
      <PillButton title="Try again" onPress={onRetry} />
    </View>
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
      icon={isCopied ? Check : Copy}
      label={isCopied ? 'Copied' : 'Copy reply'}
      onPress={async () => {
        setIsCopied(await Clipboard.setStringAsync(toPlainText(text)));
      }}
    />
  );
}

const styles = StyleSheet.create({
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
  },
  bubbleText: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: 400,
  },
  reply: {
    gap: 14,
  },
  actions: {
    flexDirection: 'row',
    marginTop: -6,
    marginLeft: -9,
  },
  failed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  failedDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  failedText: {
    flexShrink: 1,
  },
});
