import {
  memo,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  type ScrollViewProps,
  View,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { AssistantMessageView, UserMessageView } from '@/components/chat/message';
import { type Glide, glideToEnd } from '@/components/chat/take-off';
import { type Dock, DockedScrollView, keyboardHeight } from '@/components/keyboard/keyboard';
import { TextLink } from '@/components/ui/button';
import { Divider } from '@/components/ui/divider';
import { TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { dayLabel } from '@/lib/chat/labels';
import { latestReplyOf } from '@/lib/chat/changes';
import type { ChatSession, ChatState } from '@/lib/chat/session';
import type { ChatMessage } from '@/lib/chat/types';

export interface ThreadHandle {
  scrollToEnd: () => void;
}

interface ThreadProps extends Pick<
  ChatState,
  'messages' | 'nextBefore' | 'older' | 'isConnectionLost'
> {
  ref?: Ref<ThreadHandle>;
  session: ChatSession;
  /** Room to leave for Dolphin. */
  top: number;
  dock: Dock;
  onAwayFromEnd: (isAway: boolean) => void;
}

const NEAR_END = 64;
const END_SPACE = 16;
/** One page, so the thread opens at its end without empty space. */
const FIRST_RENDER = 50;
const IS_WEB = Platform.OS === 'web';

export function Thread({
  ref,
  messages,
  nextBefore,
  older,
  isConnectionLost,
  session,
  top,
  dock,
  onAwayFromEnd,
}: ThreadProps) {
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const isFollowingRef = useRef(true);
  const offsetRef = useRef(0);
  const viewportRef = useRef(0);
  const heightRef = useRef(0);
  const heightBeforeRef = useRef(0);
  const glideRef = useRef<Glide>(null);
  const firstIdRef = useRef(messages[0]?.id);
  const isMotionReduced = useReducedMotion();
  const lastId = messages.at(-1)?.id;
  const latestReplyId = latestReplyOf(messages)?.id;
  const previous = messages.at(-2);
  const isJustSent = previous?.role === 'user' && previous.delivery === 'sending';

  const scrollToEnd = useCallback((animated: boolean) => {
    if (glideRef.current?.follow()) return;
    listRef.current?.getScrollResponder()?.scrollToEnd({ animated });
  }, []);

  useImperativeHandle(ref, () => ({ scrollToEnd: () => scrollToEnd(true) }), [scrollToEnd]);

  function follow() {
    if (isFollowingRef.current) scrollToEnd(false);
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
    const { contentInset, contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    const end = contentSize.height + (contentInset?.bottom ?? 0);
    const isNearEnd = end - contentOffset.y - layoutMeasurement.height < NEAR_END;
    const isScrollingBack = contentOffset.y < offsetRef.current;
    offsetRef.current = contentOffset.y;
    if (glideRef.current?.isAt(contentOffset.y)) return;

    if (isNearEnd) {
      isFollowingRef.current = true;
    } else if (isScrollingBack) {
      isFollowingRef.current = false;
    }
    onAwayFromEnd(!isFollowingRef.current);
  }

  // The browser does not tell when only the space around the content changes.
  useLayoutEffect(() => {
    if (IS_WEB && isFollowingRef.current) scrollToEnd(false);
  }, [dock.height, scrollToEnd]);

  // Before the list is laid out again, so a new message knows where the chat ended without it.
  useLayoutEffect(() => {
    heightBeforeRef.current = heightRef.current;
    isFollowingRef.current = true;
    const list = listRef.current;
    if (!isJustSent || !list) return;
    const glide = isMotionReduced
      ? null
      : glideToEnd(list, () => {
          // Another message may have started its own by now.
          if (glideRef.current === glide) glideRef.current = null;
          if (isFollowingRef.current) scrollToEnd(false);
        });
    glideRef.current = glide;
    if (!glide) scrollToEnd(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each new message
  }, [lastId]);

  useEffect(() => {
    scrollToEnd(false);
    onAwayFromEnd(false);
  }, [lastId, onAwayFromEnd, scrollToEnd]);

  /** In a short chat a new message has further to go than the list scrolls. Only the apps ask. */
  const { sharedHeight, offset } = dock;
  const getDrop = useCallback(() => {
    const contentEnd = heightBeforeRef.current || top + END_SPACE;
    const covered = Math.max(0, keyboardHeight() - offset) + sharedHeight.get();
    return Math.max(0, viewportRef.current - covered - contentEnd);
  }, [offset, sharedHeight, top]);

  const renderScrollView = useCallback(
    (props: ScrollViewProps) => <DockedScrollView {...props} dock={dock} endSpace={END_SPACE} />,
    [dock],
  );

  return (
    <FlatList
      ref={listRef}
      // The same gutter on both sides keeps the messages in line with the message box.
      className="web:[overflow-anchor:none] web:[scrollbar-gutter:stable_both-edges]"
      contentContainerClassName="w-full max-w-3xl gap-6 self-center px-4 web:pointer-fine:max-md:px-2 md:px-6"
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
      onLayout={({ nativeEvent }) => {
        viewportRef.current = nativeEvent.layout.height;
        follow();
      }}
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
          getDrop={getDrop}
        />
      )}
      renderScrollComponent={renderScrollView}
      scrollEventThrottle={16}
    />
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
  getDrop: () => number;
}

/** Remembered, because the list asks for every row again with each word of a reply. */
const Row = memo(function Row({
  message,
  previousDate,
  isStart,
  isLatest,
  isConnectionLost,
  session,
  getDrop,
}: RowProps) {
  const day = newDay(message.createdAt, previousDate);
  // A chat that began today needs no mark at its start.
  const isMarked = day !== null && !(isStart && day === 'Today');

  return (
    <View className="gap-6">
      {isMarked ? <Divider label={day} /> : null}
      {message.role === 'user' ? (
        <UserMessageView message={message} session={session} getDrop={getDrop} />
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
