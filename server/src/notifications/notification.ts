/**
 * What Dolphin tells the user about while they do something else, and how loudly.
 *
 * `channelId` is the channel in the settings of Android, which the app makes. Its loudness is decided there, and
 * can never be changed after a phone has it: something new needs a new id.
 */
export const NOTIFICATIONS = {
  /** The user picked the time, so it may break through a Focus of iOS. */
  reminders: { channelId: "reminders", priority: "high", level: "time-sensitive", onlyWhenAway: false },
  /** Dolphin can do nothing before they answer. */
  approvals: { channelId: "approvals", priority: "high", level: "active", onlyWhenAway: true },
  answers: { channelId: "answers", priority: "high", level: "active", onlyWhenAway: true },
  /** Turned on and off with the connection, so it is not one of `MUTABLE`. */
  mail: { channelId: "mail", priority: "normal", level: "active", onlyWhenAway: false },
} as const;

export type NotificationKind = keyof typeof NOTIFICATIONS;

/** What the user can turn off in the settings, for all their devices. */
export const MUTABLE = ["reminders", "approvals", "answers"] as const satisfies NotificationKind[];

export interface Notification {
  kind: NotificationKind;
  title: string;
  body: string;
  /** The screen that it opens. */
  url: "/chat" | "/tasks" | "/settings";
  /** A newer one with the same tag takes the place of this one, also when the first could not be delivered yet. */
  tag: string;
}

const LONGEST_BODY = 180;

/** Whole letters, also in Hindi and with emoji, which are more than one character each. */
export function shorten(text: string): string {
  const line = text.replace(/\s+/gu, " ").trim();
  if (line.length <= LONGEST_BODY) return line;
  let short = "";
  for (const { segment } of new Intl.Segmenter().segment(line)) {
    if (short.length + segment.length >= LONGEST_BODY) break;
    short += segment;
  }
  return `${short.trimEnd()}…`;
}
