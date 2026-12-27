import { Tabs } from 'expo-router/js-tabs';

import { Announcer } from '@/components/shell/announcer';
import { Attention } from '@/components/shell/attention';
import { CommandMenu } from '@/components/shell/command-menu';
import { DropZone } from '@/components/shell/drop-zone';
import { Shell } from '@/components/shell/shell';
import { TabNews } from '@/components/shell/tab-news';
import { WelcomeGate } from '@/components/welcome/welcome-gate';
import { useAuth } from '@/providers/auth-provider';
import { AttachmentsProvider } from '@/providers/attachments-provider';
import { CallProvider } from '@/providers/call-provider';
import { ChatProvider } from '@/providers/chat-provider';

export { ErrorScreen as ErrorBoundary } from '@/components/error-screen';

/** The screens stay in place while another one shows, so the chat keeps its position and draft. */
export default function AppLayout() {
  const { user } = useAuth();
  if (!user) return null;

  // Another user gets another chat, with nothing left over from the last one.
  return (
    <ChatProvider key={user.id} userId={user.id}>
      <CallProvider userId={user.id}>
        <AttachmentsProvider userId={user.id}>
          <WelcomeGate user={user}>
            <TabNews />
            <Announcer />
            <Shell>
              <Tabs
                backBehavior="fullHistory"
                screenOptions={{ headerShown: false }}
                tabBar={() => null}>
                <Tabs.Screen name="chat" />
                <Tabs.Screen name="tasks" />
                <Tabs.Screen name="memory" />
                <Tabs.Screen name="connections" />
                <Tabs.Screen name="settings" />
              </Tabs>
            </Shell>
            <DropZone />
            <Attention userId={user.id} />
            <CommandMenu />
          </WelcomeGate>
        </AttachmentsProvider>
      </CallProvider>
    </ChatProvider>
  );
}
