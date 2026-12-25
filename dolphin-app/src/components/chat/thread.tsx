import ArrowDown from 'lucide-react-native/icons/arrow-down';
import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  StyleSheet,
  View,
} from 'react-native';

import { IconButton } from '@/components/chat/controls';
import { AssistantMessageView, UserMessageView } from '@/components/chat/message';
import { ContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ChatMessage, ResultCard } from '@/lib/chat/types';

interface ThreadProps {
  messages: ChatMessage[];
  gutter: number;
  onRetry: (replyId: string) => void;
  onChangeCard: (replyId: string, card: ResultCard) => void;
}

const NEAR_END = 64;

export function Thread({ messages, gutter, onRetry, onChangeCard }: ThreadProps) {
  const theme = useTheme();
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
    <View style={styles.container}>
      <FlatList
        ref={listRef}
        contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}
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
        <View style={[styles.jump, { backgroundColor: theme.background, borderColor: theme.line }]}>
          <IconButton icon={ArrowDown} label="Go to latest" onPress={() => scrollToEnd(true)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingTop: 24,
    paddingBottom: 16,
    gap: 24,
  },
  jump: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    borderRadius: 19,
    borderWidth: 1,
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.1)',
  },
});
