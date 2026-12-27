import { tool } from "ai";
import { z } from "zod";

import { type ExaPage, readWithExa } from "../providers/exa.ts";
import { type Origin, Sources, toAddress } from "./known-addresses.ts";
import { type WebAccess, webAccessSchema } from "./web-access.ts";

export { withoutUnknownLinks } from "./known-addresses.ts";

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
    const sources = new Sources(messages, { isBrief: access.hasBrief });
    // The full form of an address can look different from what the user wrote, as with a Hindi domain.
    const written = new Map(urls.map((url) => [toAddress(url) ?? url, url.trim()]));
    const pages = [...written].map(([url, asWritten], index) => {
      const origins = [sources.originOf(url), sources.originOf(asWritten)];
      const origin = origins.includes("given") ? "given" : (origins[0] ?? origins[1] ?? null);
      const problem = problemWith(url, origin, access);
      // A refused address must not become known by being in our answer.
      return { url: problem ? `Address ${index + 1}` : url, problem, isFromOutside: origin === "outside" };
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

    const read = pages.map(({ url, problem, isFromOutside }) => {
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
        ...(isFromOutside && { isFromOutside }),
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

/**
 * A page can tell the model to open an address with the user's words in it, and so send them to a stranger. One that
 * somebody gave carries nothing new. But a mail can bring many, and which of them are opened tells something too.
 */
function problemWith(url: string, origin: Origin | null, access: WebAccess): string | undefined {
  if (!toAddress(url)) return "This is not a web address.";
  if (origin === "given") return undefined;
  if (origin === "outside") {
    if (access.mayOpenFromOutside()) return undefined;
    return "Only one page that a mail, a file or an app leads to can be opened in a reply. Say so, and offer to open this one next.";
  }
  return "This address is not from the user or your tools. Search for the page, and use the address you get.";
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
