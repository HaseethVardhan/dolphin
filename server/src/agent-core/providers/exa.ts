import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { Logger } from "@nestjs/common";
import { z } from "zod";

import { charge, RUPEES_FOR_A_DOLLAR } from "./costs.ts";

const logger = new Logger("Exa");

const exaEnvSchema = z.object({
  EXA_API_KEY: z.string().trim().min(1),
  EXA_BASE_URL: z.url({ protocol: /^https?$/ }).default("https://api.exa.ai"),
});

const TRIES = 3;
const FIRST_WAIT_MS = 500;
/** The user is waiting too, so a longer wait counts as a failure. */
const LONGEST_WAIT_MS = 5_000;
const SEARCH_MS = 15_000;
/** Reading a page as it is now can take 10 seconds for the page alone. */
const READ_MS = 25_000;

const UNREACHABLE =
  "The web cannot be reached right now. Do not try again in this reply. Say that you could not look it up, and help as far as you can without it.";
const NOT_ALLOWED = "This is not allowed on the web tools. Do not try it again.";

const pageSchema = z.object({
  id: z.string().nullish(),
  url: z.string(),
  title: z.string().nullish(),
  publishedDate: z.string().nullish(),
  text: z.string().nullish(),
  highlights: z.array(z.string()).nullish(),
});
const answerSchema = z.object({
  requestId: z.string().optional(),
  results: z.array(pageSchema).default([]),
  statuses: z
    .array(
      z.object({
        id: z.string(),
        status: z.string(),
        source: z.string().optional(),
        error: z.object({ tag: z.string().optional() }).nullish(),
      }),
    )
    .default([]),
  /** Written for the model. */
  notices: z.array(z.object({ message: z.string() })).default([]),
  /** Written for us. */
  warnings: z.array(z.object({ message: z.string() })).default([]),
  costDollars: z.object({ total: z.number() }).optional(),
});
const refusalSchema = z.preprocess(
  (body) => {
    try {
      return JSON.parse(String(body));
    } catch {
      return {};
    }
  },
  z.object({
    requestId: z.string().optional(),
    error: z.string().optional(),
    tag: z.string().optional(),
  }),
);

export type ExaPage = z.infer<typeof pageSchema>;
export type ExaAnswer = z.infer<typeof answerSchema>;

export interface ExaCaller {
  /** The user this is for. Exa gets only a hash of it, to tell one user's misuse from everyone's. */
  userId?: string;
  signal?: AbortSignal;
}

/** Finds pages. See https://exa.ai/docs/reference/search. */
export function searchExa(request: object, caller: ExaCaller): Promise<ExaAnswer> {
  return ask("search", request, SEARCH_MS, caller);
}

/** Reads pages. One that cannot be read only shows in `statuses`. See https://exa.ai/docs/reference/get-contents. */
export function readWithExa(request: object, caller: ExaCaller): Promise<ExaAnswer> {
  return ask("contents", request, READ_MS, caller);
}

/** Every error it throws tells the model what to do. What went wrong is in the logs. */
async function ask(
  endpoint: "search" | "contents",
  request: object,
  timeoutMs: number,
  { userId, signal }: ExaCaller,
): Promise<ExaAnswer> {
  const settings = exaEnvSchema.safeParse(process.env);
  if (!settings.success) {
    const names = settings.error.issues.map((issue) => issue.path.join(".")).join(", ");
    logger.error(`Missing or invalid environment variables: ${names}. Set them in server/.env.`);
    throw new Error(UNREACHABLE);
  }

  const { EXA_BASE_URL, EXA_API_KEY } = settings.data;
  const post = {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": EXA_API_KEY },
    body: JSON.stringify({ ...request, ...(userId && { userIdentifier: hash(userId) }) }),
  };
  const startedAt = Date.now();

  for (let attempt = 1; ; attempt += 1) {
    const outcome = await send(`${EXA_BASE_URL}/${endpoint}`, post, timeoutMs, signal);
    if ("answer" in outcome) {
      const { requestId, costDollars, warnings } = outcome.answer;
      charge(userId, { cost: (costDollars?.total ?? 0) * RUPEES_FOR_A_DOLLAR * 1_000_000, web: 1 });
      logger.log(
        `${endpoint} took ${Date.now() - startedAt} ms and cost $${costDollars?.total ?? 0} (request ${requestId})`,
      );
      for (const { message } of warnings) logger.warn(`${endpoint}: ${message}`);
      return outcome.answer;
    }

    const { problem, isTemporary, advice = UNREACHABLE } = outcome;
    const waitMs = outcome.waitMs ?? FIRST_WAIT_MS * 2 ** (attempt - 1) * (1 + Math.random());
    if (!isTemporary || attempt >= TRIES || waitMs > LONGEST_WAIT_MS) {
      logger.error(`${endpoint} failed on try ${attempt}: ${problem}`);
      throw new Error(advice);
    }
    logger.warn(`${endpoint} failed on try ${attempt}, and is tried again: ${problem}`);
    await delay(waitMs, undefined, { signal });
  }
}

async function send(
  url: string,
  post: RequestInit,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<{ answer: ExaAnswer } | ExaFailure> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, {
      ...post,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return describeRefusal(response, await response.text());

    const answer = answerSchema.safeParse(await response.json());
    if (answer.success) return { answer: answer.data };
    return { problem: `unexpected answer: ${z.prettifyError(answer.error)}`, isTemporary: false };
  } catch (error) {
    signal?.throwIfAborted();
    // The user has waited long enough by then.
    if (timeout.aborted) return { problem: `no answer in ${timeoutMs} ms`, isTemporary: false };
    return { problem: String((error as Error).cause ?? error), isTemporary: true };
  }
}

interface ExaFailure {
  /** For the logs. */
  problem: string;
  /** Trying again may help. */
  isTemporary: boolean;
  waitMs?: number;
  /** For the model, when it can do something about it. */
  advice?: string;
}

/** See https://exa.ai/docs/admin/error-codes. */
function describeRefusal({ status, headers }: Response, body: string): ExaFailure {
  // Something in between answers with a web page when Exa is down.
  const { requestId, error, tag } = refusalSchema.safeParse(body).data ?? {};
  // What is wrong with a request can quote it, and what was searched for stays out of the logs.
  const problem = `status ${status}, ${tag}${status === 400 ? "" : `: ${error}`} (request ${requestId})`;

  if (status === 429 || status >= 500) {
    const seconds = Number.parseFloat(headers.get("retry-after") ?? "");
    return { problem, isTemporary: true, ...(seconds >= 0 && { waitMs: seconds * 1000 }) };
  }
  if (tag === "PROHIBITED_CONTENT" || tag === "CONTENT_FILTER_ERROR") {
    return { problem, isTemporary: false, advice: NOT_ALLOWED };
  }
  if (status === 400) {
    return { problem, isTemporary: false, advice: `${error}. Correct the input, then try again.` };
  }
  // The key, the credit or the plan. Only we can do something about those.
  return { problem, isTemporary: false };
}

function hash(userId: string): string {
  return createHash("sha256").update(userId).digest("hex");
}
