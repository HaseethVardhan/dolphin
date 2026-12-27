import { authorizedFetch as fetchAsUser, tokenOf } from '@/lib/authorized-fetch';
import { ChatError, toChatError } from '@/lib/chat/errors';
import type {
  AssistantMessage,
  ChatMessage,
  ChatPage,
  Decision,
  ReplyEvent,
  ReportReason,
  WorkNews,
} from '@/lib/chat/types';
import { watchSilence } from '@/lib/time-limit';

export { watchSilence };

/** Each ends when its signal says so, and none waits for ever. */
export interface ChatApi {
  loadPage: (before: number | null, signal: AbortSignal) => Promise<ChatPage>;
  send: (
    message: { id: string; replyId: string; text: string; attachmentIds: string[] },
    signal: AbortSignal,
  ) => Promise<ChatMessage[]>;
  act: (replyId: string, action: 'pause' | 'resume', signal: AbortSignal) => Promise<AssistantMessage>;
  /** Only the first decision counts. */
  decide: (
    replyId: string,
    approvalId: string,
    decision: Decision,
    signal: AbortSignal,
  ) => Promise<AssistantMessage>;
  replace: (replyId: string, newId: string, signal: AbortSignal) => Promise<AssistantMessage>;
  read: (replyId: string, signal: AbortSignal) => Promise<AssistantMessage>;
  loadWork: (signal: AbortSignal) => Promise<WorkNews>;
  stopWork: (signal: AbortSignal) => Promise<WorkNews>;
  report: (replyId: string, reason: ReportReason, signal: AbortSignal) => Promise<void>;
  /** Ends when the connection does. Throws when nothing arrives for a while. */
  stream: (replyId: string, signal: AbortSignal) => AsyncIterable<ReplyEvent>;
}

const PAGE_SIZE = 50;
const REQUEST_MS = 20_000;
/** The server answers a stream at once, so a longer wait means something is holding it back. */
const FIRST_EVENT_MS = 2_500;
/** The server sends something at least every 15 seconds. */
const SILENCE_MS = 40_000;

/** Speaks for one user only. A request that waited until someone else signed in is refused. */
export function createChatApi(userId: string): ChatApi {
  const request = <T>(path: string, options?: RequestOptions) => send<T>(userId, path, options);
  const requestReply = async (path: string, options?: RequestOptions) =>
    (await request<{ reply: AssistantMessage }>(`/replies/${path}`, options)).reply;

  return {
    loadPage: (before, signal) =>
      request(`/messages?limit=${PAGE_SIZE}${before === null ? '' : `&before=${before}`}`, { signal }),
    send: async (message, signal) =>
      (await request<{ messages: ChatMessage[] }>('/messages', { body: message, signal })).messages,
    act: (replyId, action, signal) => requestReply(`${replyId}/${action}`, { body: {}, signal }),
    decide: (replyId, approvalId, decision, signal) =>
      requestReply(`${replyId}/approvals/${approvalId}`, { body: { decision }, signal }),
    replace: (replyId, newId, signal) => requestReply(`${replyId}/replace`, { body: { id: newId }, signal }),
    read: (replyId, signal) => requestReply(replyId, { signal }),
    loadWork: (signal) => request('/work', { signal }),
    stopWork: (signal) => request('/work/stop', { body: {}, signal }),
    report: (replyId, reason, signal) => request(`/replies/${replyId}/report`, { body: { reason }, signal }),

    async *stream(replyId, signal) {
      // Renewing the session can take longer than the server does, and says nothing about the stream.
      await renewed(userId, signal);
      const watch = watchSilence(signal, FIRST_EVENT_MS);
      let hasHeard = false;
      try {
        const response = await authorizedFetch(userId, `/replies/${replyId}/events`, {
          signal: watch.signal,
        });
        if (!response.body) throw new ChatError('unreachable', 'The stream has no body');

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) return;
          hasHeard = true;
          watch.extend(SILENCE_MS);

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (line) yield JSON.parse(line) as ReplyEvent;
          }
        }
      } catch (error) {
        throw watch.hasExpired() && !hasHeard ? new ChatError('held-back') : toChatError(error);
      } finally {
        watch.end();
      }
    },
  };
}

async function renewed(userId: string, signal: AbortSignal): Promise<void> {
  const watch = watchSilence(signal, REQUEST_MS);
  try {
    await tokenOf(userId, watch.signal);
  } catch (error) {
    throw toChatError(error);
  } finally {
    watch.end();
  }
}

interface RequestOptions {
  body?: object;
  signal?: AbortSignal;
}

async function send<T>(
  userId: string,
  path: string,
  { body, signal }: RequestOptions = {},
): Promise<T> {
  const watch = watchSilence(signal, REQUEST_MS);
  try {
    const response = await authorizedFetch(userId, path, {
      signal: watch.signal,
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    return (await response.json()) as T;
  } catch (error) {
    throw toChatError(error);
  } finally {
    watch.end();
  }
}

export function authorizedFetch(userId: string, path: string, init: Parameters<typeof fetchAsUser>[2]) {
  return fetchAsUser(userId, `/chat${path}`, init);
}
