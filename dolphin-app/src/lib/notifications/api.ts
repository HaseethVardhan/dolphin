import { authorizedJson } from '@/lib/authorized-json';

/** What can be turned off, for all devices of the user. Alerts for new mail are turned on with Gmail. */
export type NotificationKind = 'reminders' | 'approvals' | 'answers';

export interface NotificationSettings {
  muted: NotificationKind[];
  /** They only say that there is something. A server from before that does not say. */
  hidesWords?: boolean;
  /** Browsers know the server by it. Null when the server is not set up for them. */
  webPushKey: string | null;
}

export type NotifiedDevice =
  | { platform: 'android' | 'ios'; token: string }
  | { platform: 'web'; token: string; webKeys: { p256dh: string; auth: string } };

export function readSettings(userId: string): Promise<NotificationSettings> {
  return authorizedJson(userId, '/notifications');
}

export function changeKind(userId: string, kind: NotificationKind, isOn: boolean): Promise<NotificationSettings> {
  return authorizedJson(userId, '/notifications', { method: 'PATCH', body: { kind, isOn } });
}

export function hideWords(userId: string, hidesWords: boolean): Promise<NotificationSettings> {
  return authorizedJson(userId, '/notifications', { method: 'PATCH', body: { hidesWords } });
}

export async function addDevice(userId: string, device: NotifiedDevice): Promise<void> {
  await authorizedJson(userId, '/notifications/devices', { method: 'PUT', body: device });
}

export async function removeDevice(userId: string, token: string): Promise<void> {
  await authorizedJson(userId, '/notifications/devices', { method: 'DELETE', body: { token } });
}

/** Whether it was sent. When it arrives is up to the system. */
export async function sendTest(userId: string, token: string): Promise<boolean> {
  return (await authorizedJson<{ sent: boolean }>(userId, '/notifications/test', { method: 'POST', body: { token } })).sent;
}

/** Whether somebody looks at this app or tab. Dolphin does not tell the phone of the user what they see here. */
export async function tellWhetherHere(
  userId: string,
  presence: { id: string; isHere: boolean; idleMs: number },
): Promise<void> {
  // The page may be gone before the answer is there.
  await authorizedJson(userId, '/notifications/here', { method: 'POST', body: presence, keepalive: true });
}
