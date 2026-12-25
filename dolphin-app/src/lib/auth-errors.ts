import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

export interface AuthActionResult {
  error: string | null;
  notice?: string;
}

export const EMAIL_TAKEN_MESSAGE =
  'This email already has an account. Sign in, or reset your password if you forgot it.';

export function emailCooldownMessage(seconds: number): string {
  return `We just emailed you. Check your inbox, or try again in ${seconds} seconds.`;
}

const MESSAGES: Record<string, string> = {
  bad_code_verifier: 'This link was replaced by a newer request. Ask for a new one.',
  email_address_not_authorized: 'We cannot send email to this address yet.',
  invalid_credentials: 'Wrong email or password.',
  over_email_send_rate_limit:
    'Too many emails were requested in the last hour, so we could not send yours. Try again later.',
  over_request_rate_limit: 'Too many attempts. Wait a few minutes, then try again.',
  pkce_code_verifier_not_found:
    'Open the link on the device where you asked for it. If you were confirming your email, that is done and you can sign in.',
  user_already_exists: EMAIL_TAKEN_MESSAGE,
};

export async function attempt(action: () => Promise<AuthActionResult>): Promise<AuthActionResult> {
  try {
    return await action();
  } catch (error) {
    return { error: authErrorMessage(error) };
  }
}

function authErrorMessage(error: unknown): string {
  if (isAuthRetryableFetchError(error)) {
    return 'Could not reach the server. Check your connection and try again.';
  }
  const seconds = isAuthError(error) && /after (\d+) seconds/.exec(error.message)?.[1];
  if (seconds) {
    return emailCooldownMessage(Number(seconds));
  }
  if (isAuthError(error) && error.code && MESSAGES[error.code]) {
    return MESSAGES[error.code];
  }
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
