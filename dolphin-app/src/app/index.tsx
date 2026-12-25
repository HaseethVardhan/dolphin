import { useEffect } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountMenu } from '@/components/chat/account-menu';
import { Composer } from '@/components/chat/composer';
import { EmptyState } from '@/components/chat/empty-state';
import { Thread } from '@/components/chat/thread';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ContentWidth } from '@/constants/theme';
import { useChat } from '@/hooks/use-chat';
import { useTheme } from '@/hooks/use-theme';

const WIDE_BREAKPOINT = 768;
const ROOMY_HEIGHT = 600;
const HEADER_HEIGHT = 52;
const KEYBOARD_GAP = 8;
const ANNOUNCEMENTS = {
  finished: 'Dolphin replied',
  failed: 'Dolphin could not reply',
  stopped: 'Reply stopped',
  working: null,
};

export default function ChatScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { messages, send, stop, retry, changeCard } = useChat();

  const isWide = width >= WIDE_BREAKPOINT;
  const gutter = isWide ? 24 : 16;
  const bottomPadding = Math.max(insets.bottom, 12);
  const lastMessage = messages.at(-1);
  const replyStatus = lastMessage?.role === 'assistant' ? lastMessage.status : null;

  useEffect(() => {
    const announcement = replyStatus && ANNOUNCEMENTS[replyStatus];
    if (announcement) {
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [replyStatus]);

  return (
    <ThemedView
      style={[
        styles.screen,
        {
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}>
      <View style={[styles.header, { paddingHorizontal: gutter, borderBottomColor: theme.line }]}>
        <ThemedText accessibilityRole="header" style={styles.name}>
          Dolphin
        </ThemedText>
        <AccountMenu top={insets.top + HEADER_HEIGHT + 4} right={insets.right + gutter - 6} />
      </View>

      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={KEYBOARD_GAP - bottomPadding}
        style={styles.body}>
        {messages.length === 0 ? (
          <View style={[styles.column, styles.body, { paddingHorizontal: gutter }]}>
            <EmptyState isRoomy={isWide && height >= ROOMY_HEIGHT} onPick={send} />
          </View>
        ) : (
          <Thread messages={messages} gutter={gutter} onRetry={retry} onChangeCard={changeCard} />
        )}
        <View
          style={[styles.column, { paddingHorizontal: gutter - 4, paddingBottom: bottomPadding }]}>
          <Composer isWorking={replyStatus === 'working'} onSend={send} onStop={stop} />
        </View>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  name: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: 600,
    letterSpacing: -0.2,
  },
  body: {
    flex: 1,
  },
  column: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
  },
});
