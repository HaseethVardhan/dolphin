import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  View,
} from 'react-native';

import { AssistantMessageView, UserMessageView } from '@/components/chat/message';
import { IconButton } from '@/components/ui/button';
import { Appear } from '@/components/ui/motion';
import type { ChatMessage, ResultCard } from '@/lib/chat/types';

interface ThreadProps {
  messages: ChatMessage[];
  onRetry: (replyId: string) => void;
  onChangeCard: (replyId: string, card: ResultCard) => void;
}

const NEAR_END = 64;

export function Thread({ messages, onRetry, onChangeCard }: ThreadProps) {
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const isFollowingRef = useRef(true);
  const offsetRef = useRef(0);
  const [isAwayFromEnd, setIsAwayFromEnd] = useState(false);

  function scrollToEnd(animated: boolean) {
    listRef.current?.getScrollResponder()?.scrollToEnd({ animated });
  }

  function follow() {
    if (isFollowingRef.current) {
      scrollToEnd(false);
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
  }, [messages.length]);

  return (
    <View className="flex-1">
      <FlatList
        ref={listRef}
        contentContainerClassName="w-full max-w-3xl gap-6 self-center px-4 pb-4 pt-6 md:px-6"
        data={messages}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(message) => message.id}
        onContentSizeChange={follow}
        onLayout={follow}
        onScroll={handleScroll}
        renderItem={({ item, index }) =>
          item.role === 'user' ? (
            <UserMessageView message={item} />
          ) : (
            <AssistantMessageView
              message={item}
              isLatest={index === messages.length - 1}
              onRetry={onRetry}
              onChangeCard={onChangeCard}
            />
          )
        }
        scrollEventThrottle={16}
      />
      {isAwayFromEnd ? (
        <View className="absolute bottom-3 self-center">
          <Appear className="rounded-control border border-border-strong bg-card shadow-float">
          <IconButton icon="arrowDown" label="Go to latest" onPress={() => scrollToEnd(true)} />
          </Appear>
        </View>
      ) : null}
    </View>
  );
}
