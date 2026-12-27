import type { PreparedFile } from '@/lib/attachments/draft';
import { authorizedFetch, watchSilence } from '@/lib/chat/api';
import { toChatError } from '@/lib/chat/errors';
import type { Attachment } from '@/lib/chat/types';

/** A large file on a poor connection. The server gives up after 5 minutes. */
const UPLOAD_MS = 290_000;
const REQUEST_MS = 30_000;

/** Speaks for one user only, as the chat does. */
export function createAttachmentApi(userId: string) {
  const ask = async <T>(
    path: string,
    init: { method: string; body?: Blob; type?: string },
    read: (response: Awaited<ReturnType<typeof authorizedFetch>>) => Promise<T>,
    { ms = REQUEST_MS, signal }: { ms?: number; signal?: AbortSignal } = {},
  ): Promise<T> => {
    const watch = watchSilence(signal, ms);
    try {
      return await read(
        await authorizedFetch(userId, `/attachments/${path}`, { ...init, signal: watch.signal }),
      );
    } catch (error) {
      throw toChatError(error);
    } finally {
      watch.end();
    }
  };

  return {
    /** Can be repeated, because the app picks the id. */
    upload: (id: string, { body, name, width, height }: PreparedFile, signal: AbortSignal) => {
      const about = new URLSearchParams({
        name,
        ...(width && height && { width: String(width), height: String(height) }),
      });
      return ask(
        `${id}?${about}`,
        // The server looks at the file itself. With another type it could take a JSON file for a request.
        { method: 'PUT', body, type: 'application/octet-stream' },
        async (response) => ((await response.json()) as { attachment: Attachment }).attachment,
        { ms: UPLOAD_MS, signal },
      );
    },
    remove: (id: string) => ask(id, { method: 'DELETE' }, async () => {}),
    download: (id: string) => ask(id, { method: 'GET' }, (response) => response.blob()),
    /** Whether the server still has it. Old files can be deleted to make room. Loads nothing of it. */
    isThere: (id: string) =>
      ask(id, { method: 'GET' }, async () => true).catch((error) => !isGone(error)),
  };
}

/** Whether the server says that there is no such file. */
export function isGone(error: unknown): boolean {
  return toChatError(error).status === 404;
}

export type AttachmentApi = ReturnType<typeof createAttachmentApi>;
