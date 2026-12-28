import type { Plugins } from "../agent-core/index.ts";
import { addressesIn } from "./gmail/addresses.ts";
import type { ReplyInfo } from "./reply-info.ts";

/** Whom and what the user has spoken of. Whatever a mail or a file names is not in here. */
export interface Known {
  /** Those that the user wrote, or saw on a card before they agreed. */
  addresses: string[];
  /** All that the user wrote, oldest first. */
  words: string[];
}

/** The apps as a reply uses them, with whom and what the user has spoken of. */
export type OpenPlugins = Plugins & { known: Known };

/** What the user has agreed to goes to exactly who was on the card, whomever else they know. */
export function knownTo({ userMessages, approvedRecipients = [], approval }: ReplyInfo): Known {
  const addresses = approval ? approval.recipients : [...userMessages.flatMap(addressesIn), ...approvedRecipients];
  return { addresses, words: userMessages };
}
