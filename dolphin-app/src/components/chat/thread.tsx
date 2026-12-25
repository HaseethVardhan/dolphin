import { memo, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  View,
} from 'react-native';

import { AssistantMessageView, UserMessageView } from '@/components/chat/message';
import { IconButton, TextLink } from '@/components/ui/button';
import { Divider } from '@/components/ui/divider';
import { Appear, TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { dayLabel } from '@/lib/chat/labels';
import { latestReplyOf } from '@/lib/chat/changes';
import type { ChatSession, ChatState } from '@/lib/chat/session';
import type { ChatMessage } from '@/lib/chat/types';

interface ThreadProps extends Pick<
  ChatState,
  'messages' | 'nextBefore' | 'older' | 'isConnectionLost'
> {
  session: ChatSession;
  /** Room to leave for Dolphin. */
  top: number;
}

const NEAR_END = 64;
/** One page, so the thread opens at its end without empty space. */
const FIRST_RENDER = 50;
const IS_WEB = Platform.OS === 'web';

export function Thread({ messages, nextBefore, older, isConnectionLost, session, top }: ThreadProps) {
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const isFollowingRef = useRef(true);
  const offsetRef = useRef(0);
  const heightRef = useRef(0);
  const firstIdRef = useRef(messages[0]?.id);
  const [isAwayFromEnd, setIsAwayFromEnd] = useState(false);
  const lastId = messages.at(-1)?.id;
  const latestReplyId = latestReplyOf(messages)?.id;

  function scrollToEnd(animated: boolean) {
    listRef.current?.getScrollResponder()?.scrollToEnd({ animated });
  }

  function follow() {
    if (isFollowingRef.current) {
      scrollToEnd(false);
    }
  }

  function handleContentSize(_width: number, height: number) {
    const added = height - heightRef.current;
    const hasOlder = firstIdRef.current !== messages[0]?.id;
    heightRef.current = height;
    firstIdRef.current = messages[0]?.id;

    if (hasOlder && !isFollowingRef.current && IS_WEB) {
      // Native keeps its place with `maintainVisibleContentPosition`, which the web does not have.
      listRef.current?.scrollToOffset({ offset: offsetRef.current + added, animated: false });
    } else {
      follow();
    }
  }

  function handleScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    const isNearEnd = contentSize.height - contentOffset.y - layoutMeasurement.height < NEAR_END;
    const isScrollingBack = contentOffset.y < offsetRef.current;
    offsetRef.current = contentOffset.y;

    if (isNearEnd) {
      isFollowingRef.current = true;
    } else if (isScrollingBack) {
      isFollowingRef.current = false;
    }
    setIsAwayFromEnd(!isFollowingRef.current);
  }

  useEffect(() => {
    isFollowingRef.current = true;
    listRef.current?.getScrollResponder()?.scrollToEnd({ animated: false });
  }, [lastId]);

  return (
    <View className="flex-1">
      <FlatList
        ref={listRef}
        // The same gutter on both sides keeps the messages in line with the message box.
        className="web:[overflow-anchor:none] web:[scrollbar-gutter:stable_both-edges]"
        contentContainerClassName="w-full max-w-3xl gap-6 self-center px-4 pb-4 web:pointer-fine:max-md:px-2 md:px-6"
        contentContainerStyle={{ paddingTop: top + 12 }}
        data={messages}
        // The web keeps its place by the height that older messages add, so they must come all at once.
        initialNumToRender={IS_WEB ? messages.length : FIRST_RENDER}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(message) => message.id}
        ListHeaderComponent={
          nextBefore === null ? undefined : <OlderMessages older={older} onLoad={session.loadOlder} />
        }
        maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        onContentSizeChange={handleContentSize}
        onLayout={follow}
        onScroll={handleScroll}
        onStartReached={() => {
          if (older === 'idle' && !isFollowingRef.current) session.loadOlder();
        }}
        onStartReachedThreshold={0.5}
        renderItem={({ item, index }) => (
          <Row
            message={item}
            previousDate={messages[index - 1]?.createdAt}
            isStart={index === 0 && nextBefore === null}
            isLatest={item.id === latestReplyId}
            isConnectionLost={isConnectionLost && item.id === latestReplyId}
            session={session}
          />
        )}
        scrollEventThrottle={16}
      />
      {isAwayFromEnd ? (
        <View className="absolute bottom-3 self-center">
          <Appear className="rounded-full border border-border-strong bg-card shadow-float">
            <IconButton icon="arrowDown" label="Go to latest" onPress={() => scrollToEnd(true)} />
          </Appear>
        </View>
      ) : null}
    </View>
  );
}

function OlderMessages({ older, onLoad }: { older: ChatState['older']; onLoad: () => void }) {
  return (
    <View className="h-9 flex-row items-center justify-center gap-2">
      {older === 'loading' ? (
        <>
          <TravelDot />
          <Text variant="small" tone="soft">
            Loading earlier messages
          </Text>
        </>
      ) : older === 'failed' ? (
        <>
          <Text variant="small" tone="soft">
            Earlier messages did not load.
          </Text>
          <TextLink title="Try again" onPress={onLoad} />
        </>
      ) : (
        <TextLink title="Show earlier messages" onPress={onLoad} />
      )}
    </View>
  );
}

interface RowProps {
  message: ChatMessage;
  previousDate: string | undefined;
  isStart: boolean;
  isLatest: boolean;
  isConnectionLost: boolean;
  session: ChatSession;
}

/** Remembered, because the list asks for every row again with each word of a reply. */
const Row = memo(function Row({
  message,
  previousDate,
  isStart,
  isLatest,
  isConnectionLost,
  session,
}: RowProps) {
  const day = newDay(message.createdAt, previousDate);
  // A chat that began today needs no mark at its start.
  const isMarked = day !== null && !(isStart && day === 'Today');

  return (
    <View className="gap-6">
      {isMarked ? <Divider label={day} /> : null}
      {message.role === 'user' ? (
        <UserMessageView message={message} session={session} />
      ) : (
        <AssistantMessageView
          message={message}
          isLatest={isLatest}
          isConnectionLost={isConnectionLost}
          session={session}
        />
      )}
    </View>
  );
});

/** The name of the day when it is not the day of the message before. One chat runs for months. */
function newDay(date: string, previousDate: string | undefined): string | null {
  const today = new Date();
  const day = dayLabel(new Date(date), today);
  return previousDate && dayLabel(new Date(previousDate), today) === day ? null : day;
}
