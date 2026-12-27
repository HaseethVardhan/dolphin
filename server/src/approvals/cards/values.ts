import { domainToASCII } from "node:url";

import type { MailPreview } from "../../agent-core/tools/mail-access.ts";
import { strangersAmong } from "../../connectors/gmail/addresses.ts";
import type { OpenPlugins } from "../../connectors/known-people.ts";
import type { Pins } from "../../connectors/reply-info.ts";

/** The user waits for the card, and it can do without a name. */
const LOOK_UP_MS = 8_000;
/** More than this stand below each other, with their number. */
const MOST_IN_A_LINE = 3;

export type Input = Record<string, unknown>;
/** What only the app knows, such as the name of a file that the model has the id of. */
export type Facts = Input | null;

export interface CardContext {
  plugins: OpenPlugins;
  timeZone?: string;
  /** For a call to Gmail. */
  mail: MailPreview | null;
}

export interface Detail {
  label: string;
  value: string | null;
  /** All of it matters, however long it is, such as everybody who gets a mail. */
  isWhole?: boolean;
}

/** What one kind of call says on its card. */
export interface Description {
  details: Detail[];
  text?: string | null;
  hint?: string | null;
  /** In place of the hint. */
  warnings?: (string | null | false)[];
  /** What has to be the same when it is done. */
  pins?: Pins;
}

export const NOT_FOUND = "Its name could not be looked up";

/** Null when it takes too long or goes wrong: then the card does without it. */
export async function lookUp(work: Promise<unknown> | undefined): Promise<Facts> {
  if (!work) return null;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LOOK_UP_MS);
  });
  try {
    const found = await Promise.race([work, late]);
    return typeof found === "object" && found !== null && !Array.isArray(found) ? (found as Input) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Composio wraps what the app says now and then, so it is looked for a little deeper too. */
export function seek(facts: unknown, key: string, depth = 2): unknown {
  if (typeof facts !== "object" || facts === null || Array.isArray(facts)) return undefined;
  const here = (facts as Input)[key];
  if (here !== undefined && here !== null) return here;
  if (depth === 0) return undefined;
  for (const value of Object.values(facts)) {
    const inside = seek(value, key, depth - 1);
    if (inside !== undefined) return inside;
  }
  return undefined;
}

/** The same for words. Others have chosen them, so they are made plain. */
export function find(facts: Facts, key: string): string | null {
  const words = textOf(seek(facts, key));
  return words && textOf(plain(words));
}

/** Without line breaks and signs that turn the direction, or a name could look like another line of the card. */
export function plain(words: string): string {
  // Two of them belong to words in Hindi, Bengali or Malayalam, and to emoji.
  return words.replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}]+/gu, " ").replace(/ {2,}/g, " ").trim();
}

export function asInput(value: unknown): Input {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Input) : {};
}

export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function numberOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Everybody whom a call names: guests, or those that a file is shared with. */
export function guestsIn({ attendees, email_address }: Input): string[] {
  const guests = listOf(attendees).flatMap((guest) => textOf(guest) ?? textOf(asInput(guest).email) ?? []);
  return [...guests, textOf(email_address) ?? ""].filter(Boolean);
}

/** Everybody of them, so that nobody gets something unseen. */
export function people(label: string, addresses: string[]): Detail {
  const isLong = addresses.length > MOST_IN_A_LINE;
  return { label: isLong ? `${label} (${addresses.length})` : label, value: addresses.join(isLong ? "\n" : ", "), isWhole: true };
}

/** `Ravi Kumar <ravi@example.com>` is Ravi Kumar to the user. */
export function nameIn(header: string | null): string | null {
  return header?.replace(/\s*<[^<>]*>\s*$/, "").replace(/^"|"$/g, "") || header;
}

/** What the user should look at twice: people they have not spoken of, and addresses that only look right. */
export function warningsAbout(addresses: string[], plugins: OpenPlugins): string[] {
  const strangers = strangersAmong(addresses, plugins.known.addresses);
  return [...(strangers.length > 0 ? [notNamed(strangers)] : []), ...lookAlikes(addresses)];
}

export function notNamed(strangers: string[]): string {
  return `You have not named ${strangers.join(" or ")} here, so check the address.`;
}

/** An address can have a letter of another alphabet that nobody can tell apart. */
export function lookAlikes(addresses: string[]): string[] {
  return addresses.flatMap((address) => {
    if (/^[\x21-\x7e]*$/.test(address)) return [];
    const [name, domain = ""] = address.split("@");
    return [`${address} has letters that only look like others. It is ${name}@${domainToASCII(domain) || domain}.`];
  });
}
