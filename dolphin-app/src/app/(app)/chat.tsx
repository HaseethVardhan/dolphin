import type { Metadata } from 'expo-router/server';
import { useEffect } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Composer } from '@/components/chat/composer';
import { EmptyState } from '@/components/chat/empty-state';
import { Thread } from '@/components/chat/thread';
import { PageTitle } from '@/components/page-title';
import { useStageHeight } from '@/components/shell/dolphin-stage';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TravelDot } from '@/components/ui/motion';
import { latestReplyOf } from '@/lib/chat/changes';
import { useChat } from '@/providers/chat-provider';

const ROOMY = { width: 768, height: 600 };
const KEYBOARD_GAP = 8;
const ANNOUNCEMENTS = {
  finished: 'Dolphin replied',
  failed: 'Dolphin could not reply',
  paused: 'Reply paused',
  stopped: 'Reply stopped',
  working: null,
};

export function generateMetadata(): Metadata {
  return { title: 'Chat · Dolphin', robots: { index: false } };
}

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { isReady, loadError, messages, notice, session, ...thread } = useChat();

  const isEmpty = isReady && messages.length === 0;
  const stageHeight = useStageHeight();
  const bottomPadding = Math.max(insets.bottom, 12);
  const replyStatus = latestReplyOf(messages)?.status ?? null;

  useEffect(() => {
    const announcement = replyStatus && ANNOUNCEMENTS[replyStatus];
    if (announcement) {
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [replyStatus]);

  return (
    <View
      role="main"
      className="flex-1"
      style={{ paddingLeft: insets.left, paddingRight: insets.right }}>
      <PageTitle>Chat · Dolphin</PageTitle>
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={KEYBOARD_GAP - bottomPadding}
        className="flex-1">
        {isEmpty ? (
          <View className="w-full max-w-3xl flex-1 self-center">
            <EmptyState
              isRoomy={width >= ROOMY.width && height >= ROOMY.height}
              top={stageHeight}
              onPick={session.send}
            />
          </View>
        ) : isReady ? (
          <Thread top={stageHeight} messages={messages} session={session} {...thread} />
        ) : (
          <View className="w-full max-w-[520px] flex-1 items-center justify-center self-center px-4">
            {loadError ? (
              <View className="w-full">
                <Alert
                  tone="destructive"
                  message={loadError}
                  action={<Button title="Try again" icon="retry" onPress={session.open} />}
                />
              </View>
            ) : (
              <View accessibilityLabel="Loading your chat">
                <TravelDot />
              </View>
            )}
          </View>
        )}
        <View
          className="w-full max-w-3xl self-center px-4 md:px-6"
          style={{ paddingBottom: bottomPadding }}>
          {notice ? <Alert tone="destructive" message={notice} /> : null}
          <Composer
            isReady={isReady}
            replyStatus={replyStatus}
            onSend={session.send}
            onPause={session.pause}
            onResume={session.resume}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
