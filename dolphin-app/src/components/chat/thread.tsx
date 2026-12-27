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
import { RowBoundary } from '@/components/chat/row-boundary';
import { easeTo, type Glide, glideToEnd } from '@/components/chat/take-off';
import { WorkLine } from '@/components/chat/work-line';
import { type Dock, DockedScrollView, keyboardHeight } from '@/components/keyboard/keyboard';
import { TextLink } from '@/components/ui/button';
import { TravelDot } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { timeLabel, workLabelOf } from '@/lib/chat/labels';
import { latestReplyOf } from '@/lib/chat/changes';
import type { ChatSession, ChatState } from '@/lib/chat/session';
import type { ChatMessage } from '@/lib/chat/types';

export interface ThreadHandle {
  scrollToEnd: () => void;
}

interface ThreadProps extends Pick<
  ChatState,
  'messages' | 'nextBefore' | 'older' | 'work' | 'isConnectionLost'
> {
  ref?: Ref<ThreadHandle>;
  session: ChatSession;
  /** Room to leave for Dolphin. */
  top: number;
  dock: Dock;
  onAwayFromEnd: (isAway: boolean) => void;
  /** Gives a message that did not get through back to the message box. */
  onEdit: (id: string) => void;
}

const NEAR_END = 64;
const END_SPACE = 16;
/** One page, so the thread opens at its end without empty space. */
const FIRST_RENDER = 50;
const IS_WEB = Platform.OS === 'web';
const BREAK_MS = 30 * 60_000;
/** Between two messages. The same as `gap-4`. */
const ROW_GAP = 16;
/** A question that is higher than this does not stay in sight above a long answer. */
const TALL_QUESTION = 160;

export function Thread({
  ref,
  messages,
  nextBefore,
  older,
  work,
  isConnectionLost,
  session,
  top,
  dock,
  onAwayFromEnd,
  onEdit,
}: ThreadProps) {
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const isFollowingRef = useRef(true);
  const offsetRef = useRef(0);
  const viewportRef = useRef(0);
  const heightRef = useRef(0);
  const heightBeforeRef = useRef(0);
  const glideRef = useRef<Glide>(null);
  const isTouchedRef = useRef(false);
  const rowHeightsRef = useRef(new Map<string, number>());
  const settledHeightRef = useRef(0);
  const settlingRef = useRef<number>(null);
  const workHeightRef = useRef(0);
  const shownIdRef = useRef<string>(undefined);
  /** The reply that is written, or comes by itself, while the chat is open. */
  const liveIdRef = useRef<string>(null);
  /** The long reply that was stopped at its start. That happens once, and then the reader decides. */
  const heldIdRef = useRef<string>(null);
  const firstIdRef = useRef(messages[0]?.id);
  const isMotionReduced = useReducedMotion();
  const lastId = messages.at(-1)?.id;
  const latestReply = latestReplyOf(messages);
  const latestReplyId = latestReply?.id;
  const previous = messages.at(-2);
  // A reply that is being written says itself what Dolphin is doing.
  const workLabel = latestReply?.status === 'working' ? null : workLabelOf(work);
  const isJustSent = previous?.role === 'user' && previous.delivery === 'sending';
  /** The answer to longer work comes unasked, so no message of the user stands before it. */
  const hasComeByItself = lastId === latestReplyId && previous?.role === 'assistant';

  /** How much of the list the message box and the keyboard lie over. Only the apps ask. */
  const { sharedHeight, offset } = dock;
  const coveredHeight = useCallback(
    () => Math.max(0, keyboardHeight() - offset) + sharedHeight.get(),
    [offset, sharedHeight],
  );

  const scrollToEnd = useCallback((animated: boolean) => {
    if (glideRef.current?.follow()) return;
    listRef.current?.getScrollResponder()?.scrollToEnd({ animated });
  }, []);

  useImperativeHandle(ref, () => ({ scrollToEnd: () => scrollToEnd(true) }), [scrollToEnd]);

  function follow() {
    // A finger on the list decides where it goes.
    if (isFollowingRef.current && !isTouchedRef.current) scrollToEnd(false);
  }

  /**
   * Where to stop when the newest reply is longer than the screen: at the question, so it can be read
   * from its start. Null when all of it fits.
   */
  function startOfReply(): number | null {
    const heights = rowHeightsRef.current;
    const reply = heights.get(lastId ?? '');
    if (reply === undefined) return null;
    const question = heights.get(previous?.id ?? '') ?? 0;
    const above = question > 0 && question < TALL_QUESTION ? question + ROW_GAP : 0;
    // On the web the dock's room is part of the content.
    const workHeight = workLabel ? workHeightRef.current + ROW_GAP : 0;
    const below = END_SPACE + workHeight + (IS_WEB ? dock.height : 0);
    const start = heightRef.current - below - reply - above - top - ROW_GAP;
    const covered = IS_WEB ? 0 : coveredHeight();
    const end = heightRef.current + covered - viewportRef.current;
    return start < end ? Math.max(0, start) : null;
  }

  /** Makes room for a reply in one movement, after all of it is laid out. */
  function settle() {
    settlingRef.current = null;
    const added = heightRef.current - settledHeightRef.current;
    settledHeightRef.current = heightRef.current;
    const list = listRef.current;
    if (!list || !isFollowingRef.current || isTouchedRef.current) return;

    const start = heldIdRef.current === lastId ? null : startOfReply();
    // Never back up, away from what the reader is looking at.
    if (start === null || start < offsetRef.current - 1) {
      if (isMotionReduced) scrollToEnd(false);
      else if (!glideRef.current?.follow()) easeTo(list, null, added);
      return;
    }
    heldIdRef.current = lastId ?? null;
    glideRef.current = null;
    easeTo(list, start, isMotionReduced ? 0 : added);
    // The button to the end shows that there is more.
    isFollowingRef.current = false;
    onAwayFromEnd(true);
  }

  function handleContentSize(_width: number, height: number) {
    const added = height - heightRef.current;
    const hasOlder = firstIdRef.current !== messages[0]?.id;
    heightRef.current = height;
    firstIdRef.current = messages[0]?.id;

    if (hasOlder && !isFollowingRef.current && IS_WEB) {
      // Native keeps its place with `maintainVisibleContentPosition`, which the web does not have. The list
      // may have moved on since it last told where it is.
      const { scrollTop } = listRef.current?.getScrollableNode() as HTMLElement;
      listRef.current?.scrollToOffset({ offset: scrollTop + added, animated: false });
    } else {
      const isReplyGrowing = lastId === liveIdRef.current && added !== 0;
      if (!isReplyGrowing) {
        settledHeightRef.current = height;
        follow();
      } else {
        // Its rows tell their heights in the same frame, before or after this.
        settlingRef.current ??= requestAnimationFrame(settle);
      }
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
  const dockHeightRef = useRef(dock.height);
  useLayoutEffect(() => {
    if (!IS_WEB) return;
    heightRef.current += dock.height - dockHeightRef.current;
    dockHeightRef.current = dock.height;
    if (isFollowingRef.current) scrollToEnd(false);
  }, [dock.height, scrollToEnd]);

  const last = messages.at(-1);
  const today = new Date().toDateString();
  useLayoutEffect(() => {
    if (last?.role === 'assistant' && last.status === 'working') liveIdRef.current = last.id;
  }, [last]);
  useEffect(
    () => () => {
      if (settlingRef.current !== null) cancelAnimationFrame(settlingRef.current);
    },
    [],
  );

  // Before the list is laid out again, so a new message knows where the chat ended without it.
  useLayoutEffect(() => {
    const isFirst = shownIdRef.current === undefined;
    shownIdRef.current = lastId;
    // It is shown from its start, like a reply that was just written, and leaves someone who reads
    // further up alone.
    if (!isFirst && hasComeByItself) {
      liveIdRef.current = lastId ?? null;
      return;
    }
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
    if (liveIdRef.current === lastId && hasComeByItself) return;
    scrollToEnd(false);
    onAwayFromEnd(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each new message
  }, [lastId, onAwayFromEnd, scrollToEnd]);

  /** In a short chat a new message has further to go than the list scrolls. Only the apps ask. */
  const getDrop = useCallback(() => {
    const contentEnd = heightBeforeRef.current || top + END_SPACE;
    return Math.max(0, viewportRef.current - coveredHeight() - contentEnd);
  }, [coveredHeight, top]);
  const handleRowHeight = useCallback((id: string, height: number) => {
    rowHeightsRef.current.set(id, height);
  }, []);

  const renderScrollView = useCallback(
    (props: ScrollViewProps) => <DockedScrollView {...props} dock={dock} endSpace={END_SPACE} />,
    [dock],
  );

  return (
    <FlatList
      ref={listRef}
      // The same gutter on both sides keeps the messages in line with the message box.
      className="web:[overflow-anchor:none] web:[scrollbar-gutter:stable_both-edges]"
      contentContainerClassName="w-full max-w-3xl gap-4 self-center px-4 web:pointer-fine:max-md:px-2 md:px-6"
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
      ListFooterComponent={
        workLabel ? (
          <View
            onLayout={({ nativeEvent }) => {
              workHeightRef.current = nativeEvent.layout.height;
            }}>
            <WorkLine label={workLabel} onStop={session.stopWork} />
          </View>
        ) : undefined
      }
      maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
      onContentSizeChange={handleContentSize}
      onLayout={({ nativeEvent }) => {
        viewportRef.current = nativeEvent.layout.height;
        follow();
      }}
      onScroll={handleScroll}
      onScrollBeginDrag={() => {
        isTouchedRef.current = true;
      }}
      onScrollEndDrag={() => {
        isTouchedRef.current = false;
      }}
      onStartReached={() => {
        if (older === 'idle' && !isFollowingRef.current) session.loadOlder();
      }}
      onStartReachedThreshold={0.5}
      renderItem={({ item, index }) => (
        <Row
          message={item}
          previousDate={messages[index - 1]?.createdAt}
          today={today}
          isStart={index === 0 && nextBefore === null}
          isLatest={item.id === latestReplyId}
          isConnectionLost={isConnectionLost && item.id === latestReplyId}
          session={session}
          getDrop={getDrop}
          onEdit={onEdit}
          onHeight={handleRowHeight}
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
  /** "Today" becomes "Yesterday" in a chat that stays open overnight. */
  today: string;
  isStart: boolean;
  isLatest: boolean;
  isConnectionLost: boolean;
  session: ChatSession;
  getDrop: () => number;
  onEdit: (id: string) => void;
  onHeight: (id: string, height: number) => void;
}

/** Remembered, because the list asks for every row again with each word of a reply. */
const Row = memo(function Row({
  message,
  previousDate,
  today,
  isStart,
  isLatest,
  isConnectionLost,
  session,
  getDrop,
  onEdit,
  onHeight,
}: RowProps) {
  const isMarked = previousDate ? isLater(message.createdAt, previousDate) : isStart;

  return (
    <View
      className="gap-4"
      onLayout={({ nativeEvent }) => onHeight(message.id, nativeEvent.layout.height)}>
      {isMarked ? (
        <Text variant="status" tone="soft" className="pb-0.5 pt-2 text-center font-normal">
          {timeLabel(new Date(message.createdAt), new Date(today))}
        </Text>
      ) : null}
      <RowBoundary text={message.text}>
        {message.role === 'user' ? (
          <UserMessageView message={message} session={session} getDrop={getDrop} onEdit={onEdit} />
        ) : (
          <AssistantMessageView
            message={message}
            isLatest={isLatest}
            isConnectionLost={isConnectionLost}
            session={session}
          />
        )}
      </RowBoundary>
    </View>
  );
});

/** The time stands above a message that comes after a break, and above the first one of a day. */
function isLater(date: string, previousDate: string): boolean {
  const [now, before] = [new Date(date), new Date(previousDate)];
  return Number(now) - Number(before) > BREAK_MS || now.getDate() !== before.getDate();
}
