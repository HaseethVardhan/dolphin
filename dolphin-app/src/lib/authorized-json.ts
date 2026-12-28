import { apiBaseUrl } from '@/lib/api';
import { authorizedFetch } from '@/lib/authorized-fetch';
import { adviceFor, ChatError, toChatError } from '@/lib/chat/errors';
import { wait } from '@/lib/chat/follow';
import { watchSilence } from '@/lib/time-limit';

const READ_MS = 20_000;
/** A change can have to wait for another service, such as Google. */
const CHANGE_MS = 60_000;
const TRIES = 3;
/** Someone looks at the screen meanwhile. */
const LONGEST_WAIT_MS = 5_000;

interface JsonInit {
  method?: string;
  body?: object;
  keepalive?: boolean;
  timeoutMs?: number;
}

/** Asks our server as this user. What it says went wrong is for the user to read. */
export async function authorizedJson<T>(
  userId: string,
  path: string,
  { method = 'GET', body, keepalive, timeoutMs = method === 'GET' ? READ_MS : CHANGE_MS }: JsonInit = {},
): Promise<T> {
  if (!apiBaseUrl) {
    throw new Error('Missing API URL configuration. Set EXPO_PUBLIC_API_URL in dolphin-app/.env.');
  }

  for (let attempt = 1; ; attempt += 1) {
    const watch = watchSilence(undefined, timeoutMs);
    try {
      const response = await authorizedFetch(userId, path, {
        method,
        signal: watch.signal,
        ...(keepalive && { keepalive }),
        ...(body && { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return (text ? JSON.parse(text) : null) as T;
    } catch (error) {
      const chatError = toChatError(error);
      if (attempt === TRIES || !isTooFast(chatError)) {
        throw new ChatError(chatError.kind, adviceFor(chatError), chatError.status);
      }
      await wait(chatError.waitMs);
    } finally {
      watch.end();
    }
  }
}

/** The server has done nothing yet, and only asks for a moment. */
function isTooFast({ kind, status, waitMs }: ChatError): boolean {
  const isAsked = kind === 'unreachable' && (status === 429 || status === 503);
  return isAsked && waitMs > 0 && waitMs <= LONGEST_WAIT_MS;
}
