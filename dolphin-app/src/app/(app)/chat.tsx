import { usePathname } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Composer, type ComposerHandle } from '@/components/chat/composer';
import { EmptyState } from '@/components/chat/empty-state';
import { Thread, type ThreadHandle } from '@/components/chat/thread';
import { ErrorAction } from '@/components/error-action';
import { KeyboardDock } from '@/components/keyboard/keyboard';
import { PageTitle } from '@/components/page-title';
import { useStageHeight } from '@/components/shell/dolphin-stage';
import { Alert } from '@/components/ui/alert';
import { IconButton } from '@/components/ui/button';
import { Fade } from '@/components/ui/fade';
import { Appear } from '@/components/ui/motion';
import { Waiting } from '@/components/ui/waiting';
import { useShortcut } from '@/hooks/use-shortcut';
import { latestReplyOf } from '@/lib/chat/changes';
import { useAuth } from '@/providers/auth-provider';
import { useCall } from '@/providers/call-provider';
import { useChat } from '@/providers/chat-provider';

const ROOMY = { width: 768, height: 600 };
const KEYBOARD_GAP = 8;
const IS_WEB = Platform.OS === 'web';

export function generateMetadata(): Metadata {
  return { title: 'Chat · Dolphin', robots: { index: false } };
}

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { user } = useAuth();
  const { isReady, loadError, messages, notice, session, ...thread } = useChat();

  const { state: callState, call, session: callSession } = useCall();
  const isEmpty = isReady && messages.length === 0;
  const stageHeight = useStageHeight();
  const bottomPadding = Math.max(insets.bottom, IS_WEB ? 16 : 12);
  const threadRef = useRef<ThreadHandle>(null);
  const composerRef = useRef<ComposerHandle>(null);
  const [isAwayFromEnd, setIsAwayFromEnd] = useState(false);
  const [dockHeight, setDockHeight] = useState(0);
  const sharedDockHeight = useSharedValue(0);
  const dock = useMemo(
    () => ({
      height: dockHeight,
      sharedHeight: sharedDockHeight,
      offset: bottomPadding - KEYBOARD_GAP,
    }),
    [bottomPadding, dockHeight, sharedDockHeight],
  );
  const handleAwayFromEnd = useCallback(
    (isAway: boolean) => {
      setIsAwayFromEnd(isAway);
      session.setReadingBack(isAway);
    },
    [session],
  );
  const handleEdit = useCallback(
    (id: string) => {
      const message = session.takeBack(id);
      if (message) composerRef.current?.putBack(message);
    },
    [session],
  );
  const replyStatus = latestReplyOf(messages)?.status ?? null;
  // The chat stays there while another screen shows.
  const isShown = usePathname() === '/chat';
  useShortcut('pause', () => session.pause(), isShown && replyStatus === 'working');

  return (
    <View
      role="main"
      className="flex-1"
      style={{ paddingLeft: insets.left, paddingRight: insets.right }}>
      <PageTitle>Chat · Dolphin</PageTitle>
      {isEmpty && user ? (
        <View className="w-full max-w-3xl flex-1 self-center">
          <EmptyState
            userId={user.id}
            isRoomy={width >= ROOMY.width && height >= ROOMY.height}
            top={stageHeight}
            dock={dock}
            onPick={session.send}
          />
        </View>
      ) : isReady ? (
        <Thread
          ref={threadRef}
          top={stageHeight}
          dock={dock}
          messages={messages}
          session={session}
          onAwayFromEnd={handleAwayFromEnd}
          onEdit={handleEdit}
          {...thread}
        />
      ) : (
        <View className="w-full max-w-[520px] flex-1 items-center justify-center self-center px-4">
          {loadError ? (
            <View className="w-full">
              <Alert
                tone="destructive"
                message={loadError}
                action={<ErrorAction message={loadError} onRetry={session.open} />}
              />
            </View>
          ) : (
            <Waiting label="Loading your chat" />
          )}
        </View>
      )}
      <KeyboardDock offset={dock.offset}>
        <Fade to="bottom" className="absolute inset-0" />
        <View
          onLayout={({ nativeEvent }) => {
            const { height: dockHeight } = nativeEvent.layout;
            sharedDockHeight.set(dockHeight);
            // It changes with every frame while the message box grows.
            // An empty chat is short, and needs its height from the start.
            setDockHeight((known) => (IS_WEB || isEmpty || known === 0 ? dockHeight : known));
          }}
          pointerEvents="box-none"
          className="w-full max-w-3xl self-center px-4 pt-3 md:px-6"
          style={{ paddingBottom: bottomPadding }}>
          {isAwayFromEnd && !isEmpty ? (
            <View className="absolute -top-9 self-center">
              <Appear className="rounded-full border border-border bg-card shadow-dock">
                <IconButton
                  icon="arrowDown"
                  label="Go to latest"
                  onPress={() => threadRef.current?.scrollToEnd()}
                />
              </Appear>
            </View>
          ) : null}
          {notice ? (
            <View className="pb-3">
              <Alert tone="destructive" message={notice} action={notice.isSignedOut ? <ErrorAction message={notice} onRetry={session.open} /> : undefined} />
            </View>
          ) : null}
          <Composer
            ref={composerRef}
            userId={user?.id ?? ''}
            isReady={isReady}
            replyStatus={replyStatus}
            onSend={session.send}
            onPause={session.pause}
            onResume={session.resume}
            isShown={isShown}
            isOnCall={callState !== null && callState.phase !== 'ended'}
            // A call that is over still has it for a moment, to play its end.
            isMicrophoneFree={callState === null || callState.problem !== null}
            onCall={call}
            onHangUp={callSession.hangUp}
          />
        </View>
      </KeyboardDock>
    </View>
  );
}
