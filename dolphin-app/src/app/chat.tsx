import type { Metadata } from 'expo-router/server';
import { useEffect } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountMenu } from '@/components/chat/account-menu';
import { Composer } from '@/components/chat/composer';
import { EmptyState } from '@/components/chat/empty-state';
import { Thread } from '@/components/chat/thread';
import { HomeLink } from '@/components/home-link';
import { PageTitle } from '@/components/page-title';
import { cn } from '@/components/ui/styles';
import { useChat } from '@/hooks/use-chat';

const ROOMY = { width: 768, height: 600 };
const KEYBOARD_GAP = 8;
const ANNOUNCEMENTS = {
  finished: 'Dolphin replied',
  failed: 'Dolphin could not reply',
  stopped: 'Reply stopped',
  working: null,
};

export function generateMetadata(): Metadata {
  return { title: 'Chat · Dolphin', robots: { index: false } };
}

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { messages, send, stop, retry, changeCard } = useChat();

  const isEmpty = messages.length === 0;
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
    <View
      role="main"
      className="flex-1 bg-background"
      style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <PageTitle>Chat · Dolphin</PageTitle>
      <View
        className={cn(
          'h-14 flex-row items-center justify-between border-b px-4 web:transition-colors web:duration-300 md:px-6',
          isEmpty ? 'border-transparent' : 'border-border',
        )}>
        <HomeLink />
        <AccountMenu />
      </View>

      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={KEYBOARD_GAP - bottomPadding}
        className="flex-1">
        {isEmpty ? (
          <View className="w-full max-w-3xl flex-1 self-center">
            <EmptyState isRoomy={width >= ROOMY.width && height >= ROOMY.height} onPick={send} />
          </View>
        ) : (
          <Thread messages={messages} onRetry={retry} onChangeCard={changeCard} />
        )}
        <View
          className="w-full max-w-3xl self-center px-4 md:px-6"
          style={{ paddingBottom: bottomPadding }}>
          <Composer isWorking={replyStatus === 'working'} onSend={send} onStop={stop} />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
