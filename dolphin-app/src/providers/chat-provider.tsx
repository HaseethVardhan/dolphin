import { createContext, type ReactNode, useContext, useState, useSyncExternalStore } from 'react';

import type { Mood } from '@/components/dolphin/swim';
import { useChatSession } from '@/hooks/use-chat-session';
import { newsIdOf, nextToSay, type Said } from '@/lib/chat/announce';
import { approvalIn, askingReplyOf, latestReplyOf, pendingApprovals } from '@/lib/chat/changes';
import { activityOf, workLabelOf } from '@/lib/chat/labels';
import type { ChatSession, ChatState } from '@/lib/chat/session';
import type { Approval, AssistantMessage, Decision, ReplyStatus } from '@/lib/chat/types';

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

/** Asks the server for the newest messages. */
export function useRefreshChat(): () => void {
  return useSession().open;
}

/** What Dolphin has asked the user and they have not answered, for whoever shows it outside the chat. */
export function useAskingReply(): AssistantMessage | null {
  const session = useSession();
  const getReply = () => askingReplyOf(session.getState().messages);
  return useSyncExternalStore(session.subscribe, getReply, getReply);
}

/** One of them as it is now, also once it is answered. */
export function useApproval(id: string | null): Approval | null {
  const session = useSession();
  const getApproval = () => (id === null ? null : approvalIn(session.getState().messages, id));
  return useSyncExternalStore(session.subscribe, getApproval, getApproval);
}

export function useDecide(): (replyId: string, approvalId: string, decision: Decision) => void {
  return useSession().decide;
}

/** Changes far less often than the chat, which changes with every few words. */
export function useMood(): Mood {
  const session = useSession();
  const getMood = () => moodOf(session.getState());
  return useSyncExternalStore(session.subscribe, getMood, getMood);
}

/** What Dolphin is doing for the user, in words, and how its last reply ended. */
export function useNews(): { activity: string | null; status: ReplyStatus | null } {
  const session = useSession();
  const getActivity = () => newsOf(session.getState());
  const getStatus = () => latestReplyOf(session.getState().messages)?.status ?? null;
  return {
    activity: useSyncExternalStore(session.subscribe, getActivity, getActivity),
    status: useSyncExternalStore(session.subscribe, getStatus, getStatus),
  };
}

export type Past = 'loading' | 'unknown' | 'none' | 'some';

/** Whether the user has ever said anything to Dolphin. It is unknown while the chat cannot be loaded. */
export function usePast(): Past {
  const session = useSession();
  const getPast = () => {
    const { isReady, loadError, messages } = session.getState();
    if (isReady) return messages.length > 0 ? 'some' : 'none';
    return loadError ? 'unknown' : 'loading';
  };
  return useSyncExternalStore(session.subscribe, getPast, getPast);
}

/**
 * The newest reply once it needs nothing more from Dolphin: `ended:` or `waiting:` and its id. Null without one,
 * and undefined until the chat is loaded.
 */
export function useLatestEnd(): string | null | undefined {
  const session = useSession();
  const getEnd = () => {
    const { isReady, messages } = session.getState();
    if (!isReady) return undefined;
    const reply = latestReplyOf(messages);
    if (reply?.status === 'waiting') return `waiting:${pendingApprovals(reply)[0]?.id}`;
    return reply?.status === 'finished' || reply?.status === 'failed' ? `ended:${reply.id}` : null;
  };
  return useSyncExternalStore(session.subscribe, getEnd, getEnd);
}

/** What a screen reader should say now. Its id changes with each piece of news, also when the words are the same. */
export function useNewsToSay(isQuiet: boolean): Said {
  const session = useSession();
  const getId = () => newsIdOf(session.getState());
  useSyncExternalStore(session.subscribe, getId, getId);
  const [said, setSaid] = useState<Said>({ id: undefined, words: '' });
  const next = nextToSay(said, session.getState(), isQuiet);
  if (next !== said) setSaid(next);
  return next;
}

function newsOf({ messages, work, isConnectionLost }: ChatState): string | null {
  const reply = latestReplyOf(messages);
  if (reply?.status === 'waiting') return 'Needs your approval';
  if (reply?.status !== 'working') return workLabelOf(work);
  if (isConnectionLost) return 'Reconnecting';
  const isWriting = reply.text.length > (reply.steps.at(-1)?.at ?? 0);
  return activityOf({ ...reply, isRetrying: false }, isWriting ? 'words' : null, false);
}

function moodOf({ messages, work, isConnectionLost }: ChatState): Mood {
  const reply = latestReplyOf(messages);
  if (isConnectionLost) return 'lost';
  if (reply?.status === 'paused') return 'asleep';
  if (reply?.status === 'waiting') return 'listening';
  if (reply?.status !== 'working') return work.length > 0 ? 'thinking' : 'idle';
  return reply.text && !reply.isRetrying ? 'writing' : 'thinking';
}
