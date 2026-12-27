import { type ModelMessage, tool } from "ai";
import { z } from "zod";

import { type ExaPage, readWithExa } from "../providers/exa.ts";
import { textOf } from "../runtime/messages.ts";
import { webAccessSchema } from "./web-access.ts";

const MOST_PAGES = 5;
/** All pages of one call share this, so that none is cut off later. */
const CHARACTERS = 15_000;

/** What to do about a page that could not be read. Exa names the reason, and adds new ones over time. */
const PROBLEMS: [tag: RegExp, advice: string][] = [
  [
    /^(CRAWL|ENTITY)_NOT_FOUND$|HTTP_(404|410)$/,
    "There is no page at this address. Do not try it again. Search for another.",
  ],
  [/TIMEOUT$|HTTP_408$/, "The page took too long. Try once more, or use another source."],
  [
    /^SOURCE_NOT_AVAILABLE$|^CRAWL_MODERATED|HTTP_403$/,
    "The site does not let us read this page. Do not try it again. Use another source.",
  ],
  [/HTTP_401$/, "This page needs a login. Do not try it again. Use another source."],
  [/HTTP_429$/, "The site gets too many requests. Use another source."],
  [
    /EMPTY_CONTENT$|CONTENT_TYPE$|TOO_LARGE$|CONVERSION_ERROR$/,
    "The page has no text that can be read. Use another source.",
  ],
  [/SSL_ERROR$|REDIRECT_LOOP$/, "The site is set up wrongly. Use another source."],
  [/NETWORK_ERROR$|HTTP_5\d\d$/, "The site did not answer. Try once more, or use another source."],
];

/** The sites that were read. */
export function sitesOf({ urls }: { urls?: unknown }): string | null {
  if (!Array.isArray(urls)) return null;
  const sites = new Set(
    urls.flatMap((url) => {
      const address = typeof url === "string" ? toAddress(url) : null;
      return address ? [new URL(address).hostname.replace(/^www\./, "").slice(0, 40)] : [];
    }),
  );
  const [first, ...others] = sites;
  if (!first) return null;
  return others.length > 0 ? `${first} and ${others.length} more` : first;
}

export const readWebPages = tool({
  description: [
    "Read web pages or PDFs, when the parts that a search gave you are not enough or when the user sends a link.",
    "Only addresses from the user or from your tools work, so search first when you have none.",
    "When a page cannot be read, do as its problem says.",
  ].join(" "),
  inputSchema: z.object({
    urls: z
      .array(z.string())
      .min(1)
      .max(MOST_PAGES)
      .describe("Full addresses, including https://. Copy them exactly."),
    needsCurrent: z
      .boolean()
      .default(false)
      .describe("True when the answer is a value that changes, such as a price, stock, a score or opening hours."),
    lookFor: z
      .string()
      .optional()
      .describe(
        "What to find in a long page. You then get the parts about it, instead of the page from its start.",
      ),
  }),
  contextSchema: webAccessSchema,
  execute: async ({ urls, needsCurrent, lookFor }, { context: access, abortSignal, messages }) => {
    access.use();
    const known = knownText(messages);
    // The full form of an address can look different from what the user wrote, as with a Hindi domain.
    const written = new Map(urls.map((url) => [toAddress(url) ?? url, url.trim()]));
    const pages = [...written].map(([url, asWritten], index) => {
      const problem = problemWith(url, known) && problemWith(asWritten, known);
      // A refused address must not become known by being in our answer.
      return { url: problem ? `Address ${index + 1}` : url, problem };
    });
    const readable = pages.flatMap(({ url, problem }) => (problem ? [] : [url]));
    if (readable.length === 0) throw new Error(describeProblems(pages));

    const maxCharacters = Math.floor(CHARACTERS / readable.length);
    const { results, statuses } = await readWithExa(
      {
        urls: readable,
        ...(lookFor ? { highlights: { query: lookFor, maxCharacters } } : { text: { maxCharacters } }),
        ...(needsCurrent && { maxAgeHours: 0 }),
      },
      { userId: access.userId, signal: abortSignal },
    );

    const read = pages.map(({ url, problem }) => {
      if (problem) return { url, problem };
      const page = results.find((result) => result.id === url || result.url === url);
      const status = statuses.find(({ id }) => id === url);
      const text = page && contentOf(page);
      if (!text) return { url, problem: adviceFor(status?.error?.tag ?? "CRAWL_EMPTY_CONTENT") };
      return {
        url,
        title: page.title ?? url,
        ...(page.publishedDate && { published: page.publishedDate.slice(0, 10) }),
        /** False for a copy from earlier, which may be out of date. */
        isLive: status?.source === "crawled",
        text,
        ...(!lookFor && text.length >= maxCharacters && {
          note: "This is only the start of the page. To find something further down, read it again with lookFor.",
        }),
      };
    });
    if (read.every((page) => "problem" in page)) throw new Error(describeProblems(read));
    return { pages: read };
  },
});

/** Null when it is not a web address. */
function toAddress(url: string): string | null {
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  if (!URL.canParse(address)) return null;
  const { protocol, hostname, href, hash } = new URL(address);
  if (!/^https?:$/.test(protocol) || !hostname.includes(".")) return null;
  return href.slice(0, href.length - hash.length);
}

/**
 * A page can tell the model to open an address with the user's words in it, and so send them to a
 * stranger. An address that was in the chat already carries nothing new, so only those are opened.
 */
function problemWith(url: string, known: string): string | undefined {
  if (!toAddress(url)) return "This is not a web address.";
  if (known.includes(comparable(url))) return undefined;
  return "This address is not from the user or your tools. Search for the page, and use the address you get.";
}

/** The model sometimes puts only the address in the brackets of a link, and then nothing can be tapped. */
const LINK_WITHOUT_WORDS = /\[(https?:\/\/[^\s\]]+)\](?!\()/gi;

/**
 * Takes out the links that neither the user nor a tool gave. The model made those up, or a web page
 * talked it into them. Links that are only written wrongly are put right.
 */
export function withoutUnknownLinks(text: string, messages: ModelMessage[]): string {
  const known = knownText(messages);
  return text
    .replace(LINK_WITHOUT_WORDS, (written, url: string) =>
      URL.canParse(url) ? `[${new URL(url).hostname.replace(/^www\./, "")}](${url})` : written,
    )
    .replace(/\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/gi, (link, words: string, url: string) =>
      isExactly(url, known) ? link : words,
    )
    .replace(/https?:\/\/[^\s)\]<>"'`]+/gi, (match) => {
      const url = match.replace(/[.,;:!?*]+$/, "");
      return isExactly(url, known) ? match : match.slice(url.length);
    });
}

/** Reading the start of a known address does no harm, but as a link it leads to another page. */
function isExactly(url: string, known: string): boolean {
  const address = comparable(url);
  for (let at = known.indexOf(address); at !== -1; at = known.indexOf(address, at + 1)) {
    if (!/^(?:[\w%=&?#~+-]|[/.:]\w)/.test(known.slice(at + address.length))) return true;
  }
  return false;
}

/** What the user and the tools said, and what earlier replies said to the user. */
function knownText(messages: ModelMessage[]): string {
  const question = messages.map(({ role }) => role).lastIndexOf("user");
  const known = messages.map((message, index) => {
    // Errors repeat what the model wrote.
    if (message.role === "tool") {
      return message.content.filter(
        (part) => part.type === "tool-result" && !part.output.type.startsWith("error"),
      );
    }
    if (message.role === "assistant") return index < question ? textOf(message) : "";
    return message.content;
  });
  return comparable(JSON.stringify(known));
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
    .replace(/^https?:\/\/(?:www\.)?/i, "")
    .replace(/\/$/, "")
    .toLowerCase();
}

function contentOf({ text, highlights }: ExaPage): string {
  return (text ?? highlights?.join("\n") ?? "").trim();
}

function adviceFor(tag: string): string {
  const advice = PROBLEMS.find(([pattern]) => pattern.test(tag))?.[1];
  return advice ?? `The page could not be read (${tag}). Use another source.`;
}

function describeProblems(pages: { url: string; problem?: string }[]): string {
  return pages.map(({ url, problem }) => `${url}: ${problem}`).join("\n");
}
