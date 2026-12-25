import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

import type { Message } from '@/lib/message';

export interface AuthActionResult {
  error: Message | null;
  notice?: Message;
}

export const EMAIL_TAKEN_MESSAGE: Message = {
  title: 'This email already has an account',
  advice: 'Sign in, or reset your password if you forgot it.',
};

export function emailCooldownMessage(seconds: number): Message {
  return {
    title: 'We just emailed you',
    advice: `Check your inbox, or try again in ${seconds} seconds.`,
  };
}

const MESSAGES: Record<string, Message> = {
  bad_code_verifier: {
    title: 'A newer link replaced this one',
    advice: 'Open the latest email, or ask for a new link.',
  },
  email_address_not_authorized: {
    title: 'We cannot email this address yet',
    advice: 'Try a different email.',
  },
  invalid_credentials: {
    title: 'That email or password is incorrect',
    advice: 'Check both and try again.',
  },
  over_email_send_rate_limit: {
    title: 'We could not send your email',
    advice: 'Too many were requested in the last hour. Try again later.',
  },
  over_request_rate_limit: {
    title: 'Too many attempts',
    advice: 'Wait a few minutes, then try again.',
  },
  pkce_code_verifier_not_found: {
    title: 'Open this link where you asked for it',
    advice:
      'It only works on the same device. If you were confirming your email, that is done and you can sign in.',
  },
  user_already_exists: EMAIL_TAKEN_MESSAGE,
};

export async function attempt(action: () => Promise<AuthActionResult>): Promise<AuthActionResult> {
  try {
    return await action();
  } catch (error) {
    return { error: authErrorMessage(error) };
  }
}

function authErrorMessage(error: unknown): Message {
  if (isAuthRetryableFetchError(error)) {
    return {
      title: 'We could not reach Dolphin',
      advice: 'Check your connection and try again.',
    };
  }
  const seconds = isAuthError(error) && /after (\d+) seconds/.exec(error.message)?.[1];
  if (seconds) {
    return emailCooldownMessage(Number(seconds));
  }
  if (isAuthError(error) && error.code && MESSAGES[error.code]) {
    return MESSAGES[error.code];
  }
  return {
    title: 'That did not work',
    advice: error instanceof Error ? error.message : 'Try again in a moment.',
  };
}
