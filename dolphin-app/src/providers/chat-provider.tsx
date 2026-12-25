import { createContext, type ReactNode, useContext, useSyncExternalStore } from 'react';

import type { Mood } from '@/components/dolphin/swim';
import { useChatSession } from '@/hooks/use-chat-session';
import { latestReplyOf } from '@/lib/chat/changes';
import type { ChatSession, ChatState } from '@/lib/chat/session';

const ChatContext = createContext<ChatSession | null>(null);

/** Holds the chat for every screen, so it goes on while the user looks at something else. */
export function ChatProvider({ userId, children }: { userId: string; children: ReactNode }) {
  return <ChatContext.Provider value={useChatSession(userId)}>{children}</ChatContext.Provider>;
}

function useSession(): ChatSession {
  const session = useContext(ChatContext);
  if (!session) throw new Error('The chat must be used within a ChatProvider.');
  return session;
}

export function useChat(): ChatState & { session: ChatSession } {
  const session = useSession();
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  return { ...state, session };
}

/** Changes far less often than the chat, which changes with every few words. */
export function useMood(): Mood {
  const session = useSession();
  const getMood = () => moodOf(session.getState());
  return useSyncExternalStore(session.subscribe, getMood, getMood);
}

function moodOf({ messages, isConnectionLost }: ChatState): Mood {
  const reply = latestReplyOf(messages);
  if (isConnectionLost) return 'lost';
  if (reply?.status === 'paused') return 'asleep';
  if (reply?.status !== 'working') return 'idle';
  return reply.text && !reply.isRetrying ? 'writing' : 'thinking';
}
