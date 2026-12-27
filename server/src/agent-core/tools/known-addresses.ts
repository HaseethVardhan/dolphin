import { extractSummary, type ModelMessage } from "ai";

import { CODE, textOf } from "../runtime/messages.ts";
import { isNote } from "../runtime/notes.ts";
import { FROM_OUTSIDE } from "./web-access.ts";

/**
 * Where an address comes from. `given`: from the user, the web tools or an earlier reply. `outside`: only from a mail, a
 * file or an app. `memory`: only from what was saved.
 */
export type Origin = "given" | "outside" | "memory";

interface Source {
  from: Origin | "model";
  text: string;
  /** A stranger may have written it. */
  isRead?: boolean;
}

const WEB_TOOLS = ["searchWeb", "readWebPages"];
const MEMORY_TOOLS = ["remember", "search_memory", "forget", "update_reminder"];
/** These say only what the model told them, or nothing. */
const SILENT_TOOLS = ["getCurrentTime", "startWork", "stopWork", "sendToChat", "dropCard", "endCall", "findAppTool"];
/** How `describeFiles` begins, after the words of the user. */
const FILES = /(?:^|\n\n)\[The user sent (?:this file|these \d+ files) with the message\./;
/** A message that begins with a bracket is ours, such as the notes of a call. A link does too. */
const OF_OURS = /^\[(?![^\]\n]*\]\()/;
const WHOLE_ADDRESS = /https?:\/\/[^\s)\]<>"'`]+/gi;
/** With a path, so that Node.js is none. */
const WITHOUT_SCHEME = /(?<![\w@./:-])(?:[\w-]+\.)+[a-z]{2,}\/[^\s)\]<>"'`]+/gi;
/** The model sometimes puts only the address in the brackets of a link, and then nothing can be tapped. */
const LINK_WITHOUT_WORDS = /\[(https?:\/\/[^\s\]]+)\](?!\()/;
const LINK = /\[([^\]\n]*)\]\(((?:https?:\/\/|www\.)[^\s)]+)\)/;
const ADDRESS = /(?:https?:\/\/|(?<![\w@./-])www\.)[^\s)\]<>"'`]+/;
/** A name of a site is no place for much that is private. */
const LONGEST_HOST = 40;

/**
 * All that addresses may come from. What the model wrote itself is no source, also when a tool or an app gives it back:
 * a page can tell it to write the words of the user into an address, and so send them to a stranger.
 *
 * `isBrief`: the message is not from the user but from Dolphin, for a helper. Only its whole addresses were checked.
 */
export class Sources {
  private readonly all: Source[];

  constructor(messages: readonly ModelMessage[], { isBrief = false } = {}) {
    const { summary } = extractSummary([...messages]);
    const question = messages.map(({ role, content }) => role === "user" && !isNote(content)).lastIndexOf(true);
    this.all = messages
      .flatMap((message, index): Source[] => {
        if (message.role === "tool") return resultsIn(message);
        if (message.role === "assistant") {
          // Only what earlier replies said has been checked. In code nothing is.
          const said = index < question ? [{ from: "given" as const, text: textOf(message).replace(CODE, " ") }] : [];
          return [...said, ...inputsIn(message)];
        }
        const words = typeof message.content === "string" ? message.content : JSON.stringify(message.content);
        if (isBrief) return [{ from: "given", text: (words.match(WHOLE_ADDRESS) ?? []).join(" ") }];
        return message === summary ? [{ from: "given", text: words.replace(CODE, " ") }] : wordsIn(words);
      })
      .map((source) => ({ ...source, text: comparable(source.text) }));
  }

  /** Null when nobody gave it. With `isExact`, the start of a longer address does not count. */
  originOf(url: string, isExact = false): Origin | null {
    const address = comparable(url);
    const has = isExact ? hasExactly : (text: string, part: string) => text.includes(part);
    let isWritten = false;
    let origin: Origin | null = null;
    for (const { from, text } of this.all) {
      if (!has(text, address)) continue;
      if (from === "given") return from;
      if (from === "model") isWritten = true;
      else if (!isWritten) origin = origin === "outside" ? origin : from;
    }
    return origin;
  }

  /** Whether there is something in it that a stranger may have written, such as a page or a mail. */
  hasReadSomething(): boolean {
    return this.all.some(({ isRead }) => isRead);
  }
}

function wordsIn(content: string): Source[] {
  if (OF_OURS.test(content)) return [{ from: "outside", text: content }];
  const files = FILES.exec(content)?.index ?? content.length;
  return [
    { from: "given", text: content.slice(0, files) },
    ...(files < content.length ? [{ from: "outside" as const, text: content.slice(files), isRead: true }] : []),
  ];
}

function resultsIn({ content }: ModelMessage & { role: "tool" }): Source[] {
  return content.flatMap((part): Source[] => {
    // Errors repeat what the model wrote.
    if (part.type !== "tool-result" || part.output.type.startsWith("error") || SILENT_TOOLS.includes(part.toolName)) return [];
    const text = JSON.stringify(part.output);
    if (MEMORY_TOOLS.includes(part.toolName)) return [{ from: "memory", text }];
    // What stands on a page that a mail has led to is no better than the mail.
    const isGiven = WEB_TOOLS.includes(part.toolName) && !FROM_OUTSIDE.test(text);
    return [{ from: isGiven ? "given" : "outside", text, isRead: true }];
  });
}

/** The web tools keep nothing and give nothing back, so what the model asked of them does no harm. */
function inputsIn({ content }: ModelMessage & { role: "assistant" }): Source[] {
  if (typeof content === "string") return [];
  return content.flatMap((part) =>
    part.type === "tool-call" && !WEB_TOOLS.includes(part.toolName) ? [{ from: "model" as const, text: JSON.stringify(part.input) }] : [],
  );
}

/**
 * Takes out the links that nobody gave. The model made those up, or a web page talked it into them. Links that are only
 * written wrongly are put right. In code nothing can be tapped, so it stays as it is. With `keepsHosts`, an address that
 * is only the name of a site may stay: Dolphin knows those of banks and railways by itself.
 */
export function withoutUnknownLinks(text: string, messages: readonly ModelMessage[], { keepsHosts = false } = {}): string {
  const sources = new Sources(messages);
  const isKnown = (url: string) => sources.originOf(url, true) !== null || (keepsHosts && isOnlyHost(url));
  return replaceOutsideCode(
    replaceOutsideCode(
      replaceOutsideCode(text, LINK_WITHOUT_WORDS, (written, url = "") =>
        URL.canParse(url) ? `[${new URL(url).hostname.replace(/^www\./, "")}](${url})` : written,
      ),
      LINK,
      (link, words = "", url = "") => (isKnown(url) ? link : words),
    ),
    ADDRESS,
    (match) => {
      const url = match.replace(/[.,;:!?*]+$/, "");
      return isKnown(url) ? match : match.slice(url.length);
    },
  );
}

/**
 * For what Dolphin writes itself. As long as nobody else had a say in it, it may name a page that it knows. After that,
 * a link could be somebody's trick to have the user, or a later reply, open it.
 */
export function withoutMadeUpLinks(text: string, messages: readonly ModelMessage[]): string {
  return new Sources(messages).hasReadSomething() ? withoutUnknownLinks(text, messages, { keepsHosts: true }) : text;
}

/**
 * What Dolphin hands to a helper, who takes the whole addresses in it for given. So only those stay that are, and one at
 * most that only a mail, a file or an app has: with several, which of them are opened could tell a stranger something.
 */
export function toBrief(messages: readonly ModelMessage[]): (text: string) => string {
  const sources = new Sources(messages);
  let left = 1;
  return (text) =>
    withoutUnknownLinks(
      text.replace(WITHOUT_SCHEME, (address) => (sources.originOf(address, true) === "given" ? `https://${address}` : address)),
      messages,
    ).replace(WHOLE_ADDRESS, (match) => {
      const url = match.replace(/[.,;:!?*]+$/, "");
      if (sources.originOf(url, true) === "given" || left-- > 0) return match;
      return match.slice(url.length);
    });
}

function replaceOutsideCode(text: string, pattern: RegExp, replace: (match: string, ...groups: string[]) => string): string {
  const codeOr = new RegExp(`(${CODE.source})|${pattern.source}`, "gi");
  return text.replace(codeOr, (match: string, code: string | undefined, ...rest) => (code ? match : replace(match, ...rest)));
}

function isOnlyHost(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { pathname, search, hash, hostname } = new URL(url);
  return pathname === "/" && !search && !hash && hostname.length <= LONGEST_HOST;
}

/** Null when it is not a web address. */
export function toAddress(url: string): string | null {
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  if (!URL.canParse(address)) return null;
  const { protocol, hostname, href, hash } = new URL(address);
  if (!/^https?:$/.test(protocol) || !hostname.includes(".")) return null;
  return href.slice(0, href.length - hash.length);
}

/** Reading the start of a known address does no harm, but as a link it leads to another page. */
function hasExactly(text: string, address: string): boolean {
  for (let at = text.indexOf(address); at !== -1; at = text.indexOf(address, at + 1)) {
    if (!/^(?:[\w%=&#~+-]|[/.:?]\w)/.test(text.slice(at + address.length, at + address.length + 2))) return true;
  }
  return false;
}

/** People and models leave out https:// and www, and write Hindi addresses in both ways. */
function comparable(text: string): string {
  return text
    .replace(/(?:%[\da-f]{2})+/gi, (encoded) => {
      try {
        return decodeURIComponent(encoded);
      } catch {
        return encoded;
      }
    })
    .replace(/^(?:https?:\/\/)?(?:www\.)?/i, "")
    .replace(/\/$/, "")
    .toLowerCase();
}
