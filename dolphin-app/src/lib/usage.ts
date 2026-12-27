import { authorizedJson } from '@/lib/authorized-json';
import type { LimitKind } from '@/lib/limits';

/** What the user has used today, and how much of it one day has. Calls are in minutes. */
export interface Usage {
  /** When all of it starts again. */
  resetsAt: string;
  today: { kind: LimitKind; used: number; most: number }[];
  storage: { usedMb: number; mostMb: number };
}

export function readUsage(userId: string): Promise<Usage> {
  return authorizedJson(userId, '/usage');
}

/** What was in them stays in the chat, so Dolphin still knows it. */
export async function deleteFilesBefore(userId: string, before: Date): Promise<number> {
  const query = new URLSearchParams({ before: before.toISOString() });
  const { deleted } = await authorizedJson<{ deleted: number }>(userId, `/chat/attachments?${query}`, {
    method: 'DELETE',
  });
  return deleted;
}
