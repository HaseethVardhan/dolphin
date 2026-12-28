import { fetch } from 'expo/fetch';

import { apiBaseUrl } from '@/lib/api';
import { ChatError, noSessionError, refusalFrom } from '@/lib/chat/errors';
import { requireSupabaseClient } from '@/lib/supabase';
import { untilAborted } from '@/lib/time-limit';

interface AuthorizedInit {
  method?: string;
  body?: string | Blob;
  type?: string;
  keepalive?: boolean;
  /** Also ends the waiting for a session that has to be renewed first. */
  signal: AbortSignal;
}

/** The access token of this user, renewed when it has run out. Fails when someone else is signed in by now. */
export async function tokenOf(userId: string, signal: AbortSignal, isRefused = false): Promise<string> {
  const { auth } = requireSupabaseClient();
  const work = async () => (isRefused ? auth.refreshSession() : auth.getSession());
  const { data, error } = await untilAborted(work(), signal);
  if (!data.session) throw noSessionError(error);
  if (data.session.user.id !== userId) throw new ChatError('signed-out');
  return data.session.access_token;
}

/** Asks our server as this user. Throws a `ChatError` when there is no answer, or when the answer is no. */
export async function authorizedFetch(
  userId: string,
  path: string,
  { type = 'application/json', ...options }: AuthorizedInit,
) {
  const fetchAs = (token: string) =>
    fetch(`${apiBaseUrl}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': type },
    });

  let response = await fetchAs(await tokenOf(userId, options.signal));
  if (response.status === 401) {
    response = await fetchAs(await tokenOf(userId, options.signal, true));
    if (response.status === 401) throw new ChatError('signed-out');
  }
  if (response.ok) return response;
  const body = await response.text().catch(() => '');
  throw refusalFrom(response.status, body, response.headers.get('Retry-After'));
}
