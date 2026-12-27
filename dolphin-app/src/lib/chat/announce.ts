import { latestReplyOf, pendingApprovals } from '@/lib/chat/changes';
import type { ChatState } from '@/lib/chat/session';
import { toPlainText } from '@/lib/markdown/plain-text';

/** A screen reader cannot be stopped in the middle of a long one as easily as an eye. */
const LONGEST = 300;

type Chat = Pick<ChatState, 'isReady' | 'messages'>;

/**
 * Changes when there is something new to say: a reply that needs nothing more from Dolphin, or its next question. Null
 * while there is none, and undefined until the chat is loaded.
 */
export function newsIdOf({ isReady, messages }: Chat): string | null | undefined {
  if (!isReady) return undefined;
  const reply = latestReplyOf(messages);
  if (!reply || reply.status === 'working') return null;
  return `${reply.status}:${pendingApprovals(reply)[0]?.id ?? reply.id}`;
}

/** The news in words, for those who cannot see them come. */
export function newsInWords({ messages }: Chat): string {
  const reply = latestReplyOf(messages);
  switch (reply?.status) {
    case 'waiting':
      return `Dolphin asks: ${pendingApprovals(reply)[0]?.card?.title ?? 'May it go on?'}`;
    case 'finished': {
      const words = toPlainText(reply.text);
      return `Dolphin: ${words.length > LONGEST ? `${words.slice(0, LONGEST)}…` : words}`;
    }
    case 'failed':
      return 'Dolphin could not reply';
    case 'paused':
      return 'Reply paused';
    case 'stopped':
      return 'Reply stopped';
    default:
      return '';
  }
}

export interface Said {
  id: string | null | undefined;
  words: string;
}

/** What to say after `before`, which stays the same when nothing is new. What was there at the start is no news. */
export function nextToSay(before: Said, chat: Chat, isQuiet: boolean): Said {
  const id = newsIdOf(chat);
  if (id === undefined || id === before.id || (id === null && before.id !== undefined)) return before;
  return { id, words: before.id === undefined || isQuiet ? '' : newsInWords(chat) };
}
