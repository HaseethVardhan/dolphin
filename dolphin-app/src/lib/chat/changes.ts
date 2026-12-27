import type {
  Approval,
  AssistantMessage,
  ChatMessage,
  ChatPage,
  Decision,
  UserMessage,
} from '@/lib/chat/types';

/** Something the user did that the server has not confirmed. */
export type Change =
  | { type: 'send'; message: UserMessage; reply: AssistantMessage }
  /** A message that did not get through. It waits until the user sends it again. */
  | { type: 'unsent'; message: UserMessage; reply: AssistantMessage }
  | { type: 'pause' | 'resume'; replyId: string }
  | { type: 'decide'; replyId: string; approvalId: string; decision: Decision }
  | { type: 'replace'; replyId: string; reply: AssistantMessage };

/** What the chat will look like once the server has done as asked. */
export function applyChange(messages: ChatMessage[], change: Change): ChatMessage[] {
  switch (change.type) {
    case 'send':
      if (messages.some(({ id }) => id === change.message.id)) return messages;
      return [...stopOpenReplies(messages), change.message, change.reply];
    case 'unsent':
      return [...messages, change.message];
    case 'pause':
      return updateReply(messages, change.replyId, (reply) =>
        reply.status === 'working' ? { ...reply, status: 'paused', isRetrying: false } : reply,
      );
    case 'resume':
      return updateReply(messages, change.replyId, (reply) =>
        reply.status === 'paused' || reply.status === 'failed'
          ? { ...reply, status: 'working', failure: null }
          : reply,
      );
    case 'decide':
      return updateReply(messages, change.replyId, (reply) => decide(reply, change.approvalId, change.decision));
    case 'replace':
      return updateReply(messages, change.replyId, () => change.reply);
  }
}

/** The first thing in a reply that the user has not decided about. */
export function pendingApprovals({ approvals = [] }: Pick<AssistantMessage, 'approvals'>): Approval[] {
  return approvals.filter(({ status }) => status === 'pending');
}

/** The reply that waits for the user. During a call it can stand further up than the latest message. */
export function askingReplyOf(messages: ChatMessage[]): AssistantMessage | null {
  const asking = messages.findLast(
    (message) => message.role === 'assistant' && message.status === 'waiting' && pendingApprovals(message).length > 0,
  );
  return asking?.role === 'assistant' ? asking : null;
}

export function approvalIn(messages: ChatMessage[], approvalId: string): Approval | null {
  for (const message of messages) {
    const found = message.role === 'assistant' && message.approvals?.find(({ id }) => id === approvalId);
    if (found) return found;
  }
  return null;
}

/** Dolphin goes on once nothing is left to decide. "Always" also answers what else of the same kind is asked. */
function decide(reply: AssistantMessage, approvalId: string, decision: Decision): AssistantMessage {
  const asked = reply.approvals?.find(({ id }) => id === approvalId);
  if (reply.status !== 'waiting' || asked?.status !== 'pending') return reply;

  const approvals = reply.approvals?.map((approval): Approval => {
    const isSame = approval.scope !== null && approval.scope === asked.scope && approval.app.id === asked.app.id;
    const isCovered = decision === 'always' && approval.status === 'pending' && isSame;
    if (approval !== asked && !isCovered) return approval;
    if (decision === 'decline') return { ...approval, status: 'declined', card: null };
    return { ...approval, status: 'approved', outcome: 'running', isAlways: decision === 'always', card: null };
  });
  const isOver = pendingApprovals({ approvals }).length === 0;
  return { ...reply, approvals, ...(isOver && { status: 'working' }) };
}

/** Puts the server's answer to a change in place. */
export function confirmChange(
  messages: ChatMessage[],
  change: Change,
  answer: ChatMessage[],
): ChatMessage[] {
  const byId = new Map(answer.map((message) => [message.id, message]));
  if (change.type === 'send') {
    const others = messages.filter(({ id }) => !byId.has(id));
    return [...stopOpenReplies(others), ...answer];
  }
  if (change.type === 'replace') {
    return messages.map((message) => (message.id === change.replyId ? answer[0] : message));
  }
  return messages.map((message) => byId.get(message.id) ?? message);
}

/** Puts the newest page in place. Older pages stay, unless there is a gap before the new one. */
export function mergePage(
  { messages, nextBefore }: ChatPage,
  page: ChatPage,
): ChatPage {
  const onPage = new Set(page.messages.map(({ id }) => id));
  const overlap = messages.findIndex(({ id }) => onPage.has(id));
  if (overlap === -1) return page;
  // A message that has not changed stays the same object, so it is not drawn again.
  const before = new Map(messages.map((message) => [message.id, message]));
  const newest = page.messages.map((message) => {
    const known = before.get(message.id);
    return known && JSON.stringify(known) === JSON.stringify(message) ? known : message;
  });
  return { messages: [...messages.slice(0, overlap), ...newest], nextBefore };
}

export function updateReply(
  messages: ChatMessage[],
  replyId: string,
  update: (reply: AssistantMessage) => ChatMessage,
): ChatMessage[] {
  return messages.map((message) =>
    message.id === replyId && message.role === 'assistant' ? update(message) : message,
  );
}

/** The reply the user can act on. Messages that were not sent may stand after it. */
export function latestReplyOf(messages: ChatMessage[]): AssistantMessage | null {
  const last = messages.findLast((message) => message.role === 'assistant' || !message.delivery);
  return last?.role === 'assistant' ? last : null;
}

const OPEN: AssistantMessage['status'][] = ['working', 'paused', 'waiting'];

/** The server allows one open reply, and stops it when the user sends something new. */
function stopOpenReplies(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) =>
    message.role === 'assistant' && OPEN.includes(message.status)
      ? {
          ...message,
          status: 'stopped',
          isRetrying: false,
          ...(message.approvals && {
            approvals: message.approvals.map((approval) =>
              // What was approved beside it is not done either.
              approval.status === 'pending' || (message.status === 'waiting' && approval.outcome === 'running')
                ? { ...approval, status: 'cancelled', outcome: null, card: null }
                : approval,
            ),
          }),
        }
      : message,
  );
}
