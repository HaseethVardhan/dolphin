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

const LINK_IS_USED_UP: Message = {
  title: 'It is too old, or was used before',
  advice: 'Each link works once. You can get a new one where you sign in.',
};

const MESSAGES: Record<string, Message> = {
  ERR_WEB_BROWSER_BLOCKED: {
    title: 'Your browser blocked the Google window',
    advice: 'Allow pop-ups for this page, then try again.',
  },
  bad_code_verifier: {
    title: 'A newer link replaced this one',
    advice: 'Open the latest email, or ask for a new link.',
  },
  email_address_not_authorized: {
    title: 'We cannot email this address yet',
    advice: 'Try a different email.',
  },
  flow_state_expired: LINK_IS_USED_UP,
  flow_state_not_found: LINK_IS_USED_UP,
  invalid_credentials: {
    title: 'That email or password is incorrect',
    advice: 'Check both and try again.',
  },
  otp_expired: LINK_IS_USED_UP,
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

/** Why the page that sent the user back did not sign them in. */
export function redirectErrorMessage(params: Record<string, string>): Message {
  const { error, error_code: code, error_description: description } = params;
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (error === 'access_denied' && !code) {
    return { title: 'Google did not get your permission', advice: 'Try again, or use your email.' };
  }
  return { title: description ?? error, advice: 'Try again, or ask for a new link.' };
}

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
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  if (MESSAGES[code]) {
    return MESSAGES[code];
  }
  return {
    title: 'That did not work',
    advice: error instanceof Error ? error.message : 'Try again in a moment.',
  };
}
