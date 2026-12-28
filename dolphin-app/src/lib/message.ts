import { ChatError } from '@/lib/chat/errors';

/** What happened, and what to do about it. */
export interface Message {
  title: string;
  advice?: string;
  /** Signing in again is all that helps. */
  isSignedOut?: true;
}

/** For a request that failed. What went wrong is for the user to read, see `authorizedJson`. */
export function messageOf(title: string, cause: unknown): Message {
  const isSignedOut = cause instanceof ChatError && cause.kind === 'signed-out';
  return {
    title,
    advice: cause instanceof Error ? cause.message : undefined,
    ...(isSignedOut && { isSignedOut }),
  };
}
