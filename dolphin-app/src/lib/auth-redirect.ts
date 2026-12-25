import * as AuthSession from 'expo-auth-session';

import { attempt, type AuthActionResult } from '@/lib/auth-errors';
import { authRedirectScheme, requireSupabaseClient } from '@/lib/supabase';

export const authRedirectUrl = AuthSession.makeRedirectUri({
  path: 'auth/callback',
  native: `${authRedirectScheme}://auth/callback`,
});

let latestRedirect: { url: string; result: Promise<AuthActionResult> } | null = null;

export function completeAuthRedirect(url: string): Promise<AuthActionResult> {
  if (latestRedirect?.url !== url) {
    latestRedirect = { url, result: attempt(() => exchangeRedirectCode(url)) };
  }
  return latestRedirect.result;
}

async function exchangeRedirectCode(url: string): Promise<AuthActionResult> {
  const { searchParams, hash } = new URL(url);
  const params: Record<string, string> = Object.fromEntries([
    ...searchParams,
    ...new URLSearchParams(hash.slice(1)),
  ]);

  if (params.error || params.error_description) {
    return {
      error: { title: params.error_description ?? params.error, advice: 'Ask for a new link.' },
    };
  }
  if (!params.code) {
    return { error: { title: 'This link is not valid', advice: 'Ask for a new one.' } };
  }

  const { error } = await requireSupabaseClient().auth.exchangeCodeForSession(params.code, {
    flowId: params.sb_flow_id,
  });
  if (error) throw error;
  return { error: null };
}
