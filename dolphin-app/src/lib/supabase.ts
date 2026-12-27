import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

import { createAuthStorage } from '@/lib/auth-storage';
import type { Message } from '@/lib/message';
import { watchSilence } from '@/lib/time-limit';
import '@/lib/web-crypto';

const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
const supabasePublishableKey = (process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

export const authRedirectScheme =
  (process.env.EXPO_PUBLIC_AUTH_REDIRECT_SCHEME ?? '').trim() || 'dolphin';

export const isSupabaseConfigured =
  supabaseUrl.length > 0 && supabasePublishableKey.length > 0;

export const supabaseConfigError: Message | null = isSupabaseConfigured
  ? null
  : {
      title: 'Sign-in is not set up',
      advice:
        'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in dolphin-app/.env.',
    };

/** The name Supabase would give it by itself. Another one would sign everyone out. */
const sessionKey = isSupabaseConfigured
  ? `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
  : '';

export const authStorage = createAuthStorage(sessionKey);

/** Longer than a renewal takes on a poor connection: one that is cut off has to be done again. */
const AUTH_MS = 15_000;

/** Supabase waits for ever, and everything we ask our own server waits for the session. */
async function fetchInTime(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const watch = watchSilence(init?.signal ?? undefined, AUTH_MS);
  try {
    const response = await fetch(input, { ...init, signal: watch.signal });
    // Many people can share one address, and Supabase limits it. It would take that for the end of the session, and
    // sign the user out. As a lost connection, it keeps the session and tries again.
    if (response.status === 429 && String(input).includes('grant_type=refresh_token')) {
      throw new TypeError('Too many at once');
    }
    const body = await response.text();
    const { status, statusText, headers } = response;
    return new Response(body || null, { status, statusText, headers });
  } finally {
    watch.end();
  }
}

/**
 * The session as this device last knew it. Supabase first renews one that has run out, and without a
 * connection it tries that for half a minute and then says that there is none.
 */
export async function readKeptSession(): Promise<Session | null> {
  try {
    const session = JSON.parse((await authStorage.getItem(sessionKey)) ?? 'null') as Session | null;
    return session?.user?.id ? session : null;
  } catch {
    return null;
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      global: { fetch: fetchInTime },
      auth: {
        storage: authStorage,
        storageKey: sessionKey,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
        experimental: { appendPkceFlowIdToRedirects: true },
      },
    })
  : null;

export function requireSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error('Supabase is not configured. Check your environment variables.');
  }
  return supabase;
}

export async function isGoogleSignInEnabled(): Promise<boolean> {
  try {
    const response = await fetchInTime(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabasePublishableKey },
    });
    const settings = await response.json();
    return settings.external?.google !== false;
  } catch {
    return true;
  }
}
