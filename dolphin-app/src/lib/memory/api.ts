import { authorizedJson } from '@/lib/authorized-json';

export type MemoryType = 'semantic' | 'episodic' | 'procedural' | 'prospective';
export type ReminderStatus = 'pending' | 'waiting_approval' | 'done' | 'cancelled';
export type ReminderAction = 'complete' | 'cancel';

export interface ReminderInfo {
  memoryId: string;
  kind: 'remind' | 'task';
  triggerType: 'time' | 'topic';
  dueAt: string | null;
  repeatRule: string | null;
  needsApproval: boolean;
  status: ReminderStatus;
  lastRunAt: string | null;
}

export interface MemoryItem {
  id: string;
  type: MemoryType;
  content: string;
  data: Record<string, unknown>;
  importance: number;
  pinned: boolean;
  status: 'active' | 'replaced';
  replacesId: string | null;
  sourceMessageIds: string[];
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  reminder?: ReminderInfo | null;
}

export interface MemoryPage {
  memories: MemoryItem[];
  /** How many there are in all. A server from before there were pages does not say, and gives no other page. */
  total?: number;
  /** Give it back for the page after this one. */
  nextBefore?: string | null;
}

const PAGE = 50;

/** The newest first. */
export function listMemories(userId: string, type?: MemoryType, before?: string): Promise<MemoryPage> {
  const query = new URLSearchParams({ limit: String(PAGE), ...(type && { type }), ...(before && { before }) });
  return authorizedJson(userId, `/memory?${query}`);
}

export async function deleteMemory(userId: string, id: string): Promise<void> {
  await authorizedJson<{ deleted: boolean }>(userId, `/memory/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function listReminders(userId: string): Promise<MemoryItem[]> {
  const result = await authorizedJson<{ reminders: MemoryItem[] }>(userId, '/memory/reminders');
  return result.reminders;
}

export async function actOnReminder(
  userId: string,
  id: string,
  action: ReminderAction,
): Promise<MemoryItem> {
  const result = await authorizedJson<{ reminder: MemoryItem }>(
    userId,
    `/memory/reminders/${encodeURIComponent(id)}/action`,
    {
      method: 'POST',
      body: { action },
    },
  );
  return result.reminder;
}
