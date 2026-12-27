import * as AuthSession from 'expo-auth-session';
import { Platform } from 'react-native';

import { attempt, type AuthActionResult, redirectErrorMessage } from '@/lib/auth-errors';
import { keep, readKept } from '@/lib/kept-texts';
import { authRedirectScheme, requireSupabaseClient } from '@/lib/supabase';

export const authRedirectUrl = AuthSession.makeRedirectUri({
  path: 'auth/callback',
  native: `${authRedirectScheme}://auth/callback`,
});

/** A link in a mail that works in every browser, because it brings all that Supabase needs to know. */
export interface MailLink {
  type: 'email' | 'recovery';
  tokenHash: string;
  /** Whose account it is for, as the link says. */
  email: string | null;
}

/** Null for any other link, such as those of mails from before there were these. */
export function mailLinkIn(url: string): MailLink | null {
  const { token_hash: tokenHash, type, email = null } = paramsIn(url);
  return tokenHash && (type === 'email' || type === 'recovery') ? { type, tokenHash, email } : null;
}

/** Call it when the user has pressed something. Programs that look at mails open the links in them too. */
export function openMailLink({ type, tokenHash, email }: MailLink): Promise<AuthActionResult> {
  return attempt(async () => {
    const { auth } = requireSupabaseClient();
    const { data, error } = await auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) throw error;
    // Someone could send a link to their own account, and read what is written there.
    if (email && data.user?.email?.toLowerCase() !== email.toLowerCase()) {
      await auth.signOut({ scope: 'local' });
      return NOT_VALID;
    }
    return { error: null };
  });
}

const LAST_LINK = 'dolphin-last-link';

/**
 * Android starts the app with the link that opened it first, also when it comes back from the recent apps much later.
 * By then it is used up, and nobody has asked for it again.
 */
export function isOpenedBefore(url: string): boolean {
  return Platform.OS === 'android' && readKept(LAST_LINK) === url;
}

let latestRedirect: { url: string; result: Promise<AuthActionResult> } | null = null;

export function completeAuthRedirect(url: string): Promise<AuthActionResult> {
  if (latestRedirect?.url !== url) {
    latestRedirect = { url, result: attempt(() => exchangeRedirectCode(url)) };
  }
  return latestRedirect.result;
}

const NOT_VALID: AuthActionResult = {
  error: { title: 'This link is not valid', advice: 'Ask for a new one.' },
};

async function exchangeRedirectCode(url: string): Promise<AuthActionResult> {
  const params = paramsIn(url);
  if (params.error || params.error_description) {
    return { error: redirectErrorMessage(params) };
  }
  if (!params.code) return NOT_VALID;

  const { error } = await requireSupabaseClient().auth.exchangeCodeForSession(params.code, {
    flowId: params.sb_flow_id,
  });
  // Opened in another browser than the one that asked. For a new account all is done by then.
  if (error?.code === 'pkce_code_verifier_not_found') {
    return {
      error: null,
      notice: {
        title: 'Now sign in',
        advice:
          'Your email is confirmed. If you want a new password, ask for another link, and open it in the browser where you asked for it.',
      },
    };
  }
  if (error) throw error;
  if (Platform.OS === 'android') keep(LAST_LINK, url);
  return { error: null };
}

function paramsIn(url: string): Record<string, string> {
  const { searchParams, hash } = new URL(url);
  return Object.fromEntries([...searchParams, ...new URLSearchParams(hash.slice(1))]);
}
