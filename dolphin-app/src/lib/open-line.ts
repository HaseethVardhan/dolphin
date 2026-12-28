import { isAuthRetryableFetchError } from '@supabase/supabase-js';

import { apiBaseUrl } from '@/lib/api';
import type { Line } from '@/lib/line';
import { requireSupabaseClient } from '@/lib/supabase';

export function openLine(path: '/calls' | '/dictation'): Line {
  return new WebSocket(`${apiBaseUrl.replace(/^http/, 'ws')}${path}`);
}

/** Who the line is for. Null when they are signed out. After the server refused a token, it has to be a new one. */
export async function tokenOf(userId: string, wasRefused: boolean): Promise<string | null> {
  const { auth } = requireSupabaseClient();
  const { data, error } = await (wasRefused ? auth.refreshSession() : auth.getSession());
  // Without a connection an old session cannot be renewed, but the user is still signed in.
  if (isAuthRetryableFetchError(error)) throw error;
  return data.session?.user.id === userId ? data.session.access_token : null;
}
