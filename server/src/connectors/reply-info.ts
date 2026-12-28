import type { Account } from "./composio.service.ts";
import type { ConnectionRow } from "./connection.service.ts";

/** What a reply works for, and who the user has spoken of. All apps get the same. */
export interface ReplyInfo {
  /** What the user asked for. However often it is answered or gone on with, a mail goes out once for it. */
  requestId: string;
  timeZone?: string;
  /** All that the user wrote, as far as the model still reads it. */
  userMessages: string[];
  /** Who the user has agreed to write to, invite or share with lately. */
  approvedRecipients?: string[];
  /** Set when the user has agreed to exactly this, and saw who it goes to. */
  approval?: Agreed;
  signal: AbortSignal;
  /** Called before the model reads or changes something in an app, so that nothing of it goes into memory. */
  onUse: (connectionId: string) => Promise<void>;
  /** What the reply has looked up so far, in all apps together. */
  reply?: Account["reply"];
}

/** The part of an approval that matters when it is carried out. */
export interface Agreed {
  id: string;
  recipients: string[];
  /** What has to be the same as on the card, such as the last commit of what is merged. */
  pins?: Pins;
}

export type Pins = Record<string, string>;

/** Whose app it is. What the user has agreed to is not counted against the reply. */
export function accountOf({ userId, vendorConnectionId }: ConnectionRow, { approval, reply }: ReplyInfo): Account {
  return { userId, accountId: vendorConnectionId, ...(!approval && reply && { reply }) };
}
