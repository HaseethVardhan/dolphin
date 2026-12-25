import type { ChatApi } from '@/lib/chat/api';
import { type ChatError, toChatError } from '@/lib/chat/errors';
import type { ReplyEvent } from '@/lib/chat/types';

/** Any other event after `connection-lost` means that we are connected again. */
export type FollowEvent = ReplyEvent | { type: 'connection-lost' };

const POLL_MS = 1_000;
const MAX_WAIT_MS = 8_000;

const POLL_FOR_MS = 10 * 60_000;

/**
 * Some networks and hosts hold a stream back until it ends. Once seen, we ask instead for a while:
 * the next network may be better, but finding out costs a few seconds.
 */
let streamsHeldBackUntil = 0;

/**
 * Everything that happens to a reply until it is no longer being written. The server writes it
 * whether we listen or not, so a lost connection only means asking again.
 */
export async function* followReply(
  api: Pick<ChatApi, 'read' | 'stream'>,
  replyId: string,
  signal: AbortSignal,
): AsyncGenerator<FollowEvent> {
  let failures = 0;

  while (!signal.aborted) {
    let hasHeard = false;
    let isHeldBack = false;
    try {
      if (Date.now() >= streamsHeldBackUntil) {
        for await (const event of api.stream(replyId, signal)) {
          hasHeard = true;
          failures = 0;
          yield event;
          if (isSettled(event)) return;
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      const { kind } = throwIfFinal(error);
      isHeldBack = kind === 'held-back';
    }
    if (signal.aborted) return;

    if (!hasHeard) {
      try {
        const reply = await api.read(replyId, signal);
        if (isHeldBack) streamsHeldBackUntil = Date.now() + POLL_FOR_MS;
        failures = 0;
        yield { type: 'reply', reply };
        if (reply.status !== 'working') return;
      } catch (error) {
        if (signal.aborted) return;
        throwIfFinal(error);
        failures += 1;
        yield { type: 'connection-lost' };
      }
    }
    await wait(failures > 0 ? Math.min(500 * 2 ** failures, MAX_WAIT_MS) : POLL_MS, signal);
  }
}

function isSettled(event: ReplyEvent): boolean {
  return event.type === 'reply' && event.reply.status !== 'working';
}

/** A lost connection may come back. Being signed out or refused will not change by asking again. */
function throwIfFinal(error: unknown): ChatError {
  const chatError = toChatError(error);
  if (chatError.kind === 'signed-out' || chatError.kind === 'rejected') throw chatError;
  return chatError;
}

/** Resolves early when the signal aborts. */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const end = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    signal?.addEventListener('abort', end);
  });
}
