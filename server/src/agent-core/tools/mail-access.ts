import { z } from "zod";

export const MAIL_CHANGES = [
  "archive",
  "move_to_inbox",
  "mark_read",
  "mark_unread",
  "star",
  "unstar",
  "add_label",
  "remove_label",
  "mark_spam",
  "not_spam",
  "trash",
  "restore",
] as const;

export type MailChange = (typeof MAIL_CHANGES)[number];

export interface NewMail {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
}

export interface MailReply {
  threadId: string;
  body: string;
  /** Everyone in the conversation, instead of only who wrote last. */
  toAll?: boolean;
}

export interface MailForward {
  messageId: string;
  /** The conversation that it is in. Not there in those that were asked about before it was needed. */
  threadId?: string;
  to: string[];
  note?: string;
}

export interface MailDraft extends NewMail {
  /** The conversation that it answers. */
  threadId?: string;
  /** The draft that it takes the place of. */
  draftId?: string;
}

/** What a mail is to the user. */
export interface MailHead {
  from: string;
  subject: string;
  date: string;
  files: string[];
}

/** What a call does, looked up before it is done: who a mail goes to and what is in it, or which mails are changed. */
export interface MailPreview {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string | null;
  text: string | null;
  /** Those of them that the user has not named, in words or by agreeing to a mail to them. */
  strangers: string[];
  /** The mail that is forwarded, or those that are changed. Null for one that could not be looked up. */
  mails?: (MailHead | null)[];
  /** Changes when the draft does. */
  version?: string;
}

/** The mail of the user, for one reply. What the tools give the model is what these return. */
export type MailAccess = {
  /** The address of the user. */
  account: string;
  search: (input: { query: string; limit?: number }) => Promise<unknown>;
  read: (input: { threadId: string }) => Promise<unknown>;
  send: (input: NewMail) => Promise<unknown>;
  reply: (input: MailReply) => Promise<unknown>;
  forward: (input: MailForward) => Promise<unknown>;
  draft: (input: MailDraft) => Promise<unknown>;
  sendDraft: (input: { draftId: string }) => Promise<unknown>;
  preview: (tool: string, input: unknown) => Promise<MailPreview>;
  organize: (input: { change: MailChange; threadIds: string[]; label?: string }) => Promise<unknown>;
};

export const mailAccessSchema = z.custom<MailAccess>();
