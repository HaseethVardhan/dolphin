import { isAuthRetryableFetchError } from '@supabase/supabase-js';

import { apiBaseUrl } from '@/lib/api';
import { requireSupabaseClient } from '@/lib/supabase';

const UNREACHABLE = 'Dolphin cannot be reached. Check your connection and try again.';

/** Asks our server as this user. What it says went wrong is for the user to read. */
export async function authorizedJson<T>(
  userId: string,
  path: string,
  init: { method?: string; body?: object; keepalive?: boolean } = {},
): Promise<T> {
  if (!apiBaseUrl) {
    throw new Error('Missing API URL configuration. Set EXPO_PUBLIC_API_URL in dolphin-app/.env.');
  }
  const { auth } = requireSupabaseClient();
  const { data, error } = await auth.getSession();
  // After an hour without a connection the session only could not be renewed yet.
  if (isAuthRetryableFetchError(error)) throw new Error(UNREACHABLE);
  if (data.session?.user.id !== userId) {
    throw new Error('You are signed out. Sign in again to continue.');
  }

  const doFetch = (token: string) =>
    fetch(`${apiBaseUrl}${path}`, {
      method: init.method ?? 'GET',
      keepalive: init.keepalive,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    }).catch(() => {
      // Each browser says it in its own way, and none says what to do.
      throw new Error(UNREACHABLE);
    });

  let response = await doFetch(data.session.access_token);
  if (response.status === 401) {
    const refreshed = await auth.refreshSession();
    if (isAuthRetryableFetchError(refreshed.error)) throw new Error(UNREACHABLE);
    if (!refreshed.data.session || refreshed.data.session.user.id !== userId) {
      throw new Error('Your session expired. Sign in again.');
    }
    response = await doFetch(refreshed.data.session.access_token);
  }

  if (!response.ok) {
    throw new Error(messageIn(await response.text().catch(() => '')) ?? `Request failed (${response.status})`);
  }

  return (await response.json()) as T;
}

function messageIn(body: string): string | null {
  try {
    const { message } = JSON.parse(body) as { message?: unknown };
    return typeof message === 'string' ? message : null;
  } catch {
    return body || null;
  }
}
