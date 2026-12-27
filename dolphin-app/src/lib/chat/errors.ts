import { isAuthRetryableFetchError } from '@supabase/supabase-js';

import type { ReplyFailure } from '@/lib/chat/types';
import { type Limit, wordsFor, wordsForPause } from '@/lib/limits';
import type { Message } from '@/lib/message';

/**
 * - `unreachable`: no answer from the server, or it is having trouble. Worth trying again.
 * - `held-back`: a stream opened but delivered nothing. Some hosts and networks keep it until it ends.
 * - `signed-out`: the server no longer accepts our session.
 * - `rejected`: the server understood and said no, such as when the chat has moved on.
 * - `limited`: the user has had all of something for today, or Dolphin rests. The words say until when.
 */
export type ChatErrorKind = 'unreachable' | 'held-back' | 'signed-out' | 'rejected' | 'limited';

export class ChatError extends Error {
  readonly kind: ChatErrorKind;
  /** What the server answered, if it did. */
  readonly status: number | null;
  /** What the user should read about it, if the server said so. */
  readonly words: Message | null;
  /** How long the server wants us to wait before we ask again. */
  readonly waitMs: number;

  constructor(
    kind: ChatErrorKind,
    message: string = kind,
    status: number | null = null,
    { words = null, waitMs = 0 }: { words?: Message | null; waitMs?: number } = {},
  ) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.words = words;
    this.waitMs = waitMs;
  }
}

/** Asking again will not change it. */
export function isFinal({ kind }: ChatError): boolean {
  return kind === 'signed-out' || kind === 'rejected' || kind === 'limited';
}

export function toChatError(error: unknown): ChatError {
  return error instanceof ChatError ? error : new ChatError('unreachable', String(error));
}

/** Why there is no session. After an hour without a connection it only could not be renewed yet. */
export function noSessionError(error: unknown): ChatError {
  return new ChatError(isAuthRetryableFetchError(error) ? 'unreachable' : 'signed-out');
}

/** Nobody waits longer than this for a server that only says "not so fast". */
const LONGEST_WAIT_MS = 60_000;
const LONGEST_WORDS = 300;

interface Said {
  code?: unknown;
  reason?: unknown;
  error?: unknown;
  message?: unknown;
  limit?: Limit;
  resetsAt?: string | null;
}

/** What it means that the server said no. `body` can also come from what stands before it, such as a proxy. */
export function refusalFrom(status: number, body: string, retryAfter: string | null): ChatError {
  const said = readSaid(body);
  const message = typeof said.message === 'string' && said.message.length <= LONGEST_WORDS ? said.message : null;
  const limited = (words: Message) => new ChatError('limited', `Status ${status}`, status, { words });
  if (said.code === 'limit_reached' && said.limit) return limited(wordsFor(said.limit, message ?? ''));
  if (said.code === 'paused') {
    return limited(wordsForPause(typeof said.reason === 'string' ? said.reason : null, said.resetsAt ?? null));
  }

  const isPassing = status >= 500 || status === 408 || status === 429;
  // With one of these it was written for the user. Everything else is what the server says by itself, such as "Not Found".
  const isOurs = Boolean(said.code ?? said.reason) || (!isPassing && Boolean(said.error));
  const words = message && isOurs && !message.startsWith('Cannot ') ? { title: message } : null;
  const waitMs = Math.min(LONGEST_WAIT_MS, Math.max(0, Number(retryAfter) || 0) * 1_000);
  return new ChatError(isPassing ? 'unreachable' : 'rejected', `Status ${status}`, status, { words, waitMs });
}

function readSaid(body: string): Said {
  try {
    const said: unknown = JSON.parse(body);
    return typeof said === 'object' && said !== null ? said : {};
  } catch {
    return {};
  }
}

const IS_ON_OUR_SIDE = 'It is not your connection. Try again in a minute.';

/** What to do about it, in words for the user. The title above them says what did not work. */
export function adviceFor(error: unknown): string {
  const { kind, status, words } = toChatError(error);
  if (kind === 'signed-out') return `${SIGNED_OUT.title}. ${SIGNED_OUT.advice}`;
  if (words) return words.advice ? `${words.title}. ${words.advice}` : words.title;
  if (kind === 'rejected') return 'That did not work. Try again.';
  if (status !== null) return `Dolphin is having trouble right now. ${IS_ON_OUR_SIDE}`;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You are offline. Try again when you are back.';
  }
  return 'Check your connection, then try again.';
}

export const SIGNED_OUT: Message = {
  title: 'Please sign in again',
  advice: 'Your chat is saved.',
  isSignedOut: true,
};

export const REPLY_FAILURES: Record<ReplyFailure, Message> = {
  busy: {
    title: 'Dolphin is very busy',
    advice: 'Your message is saved. Wait a minute, then try again.',
  },
  unavailable: {
    title: 'Dolphin could not finish',
    advice: 'It tried several times. Your message is saved, so try again in a moment.',
  },
  empty: {
    title: 'Dolphin had no answer',
    advice: 'Try again, or ask in other words.',
  },
  refused: {
    title: 'Dolphin cannot answer this',
    advice: 'Try asking in other words.',
  },
  interrupted: {
    title: 'The reply was interrupted',
    advice: 'Everything so far is saved. Try again to go on.',
  },
  internal: {
    title: 'Something went wrong on our side',
    advice: 'Your message is saved. Try again later.',
  },
};
