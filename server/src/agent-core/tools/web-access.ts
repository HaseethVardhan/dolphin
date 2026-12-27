import type { ModelMessage } from "ai";
import { z } from "zod";

import type { Budget } from "../providers/costs.ts";

/** What `readWebPages` says of a page that only a mail, a file or an app has led to. */
export const FROM_OUTSIDE = /\\*"isFromOutside\\*":true/;
const WEB_TOOLS = ["searchWeb", "readWebPages"];
/** Each use adds up to 6,000 tokens to what the model has to read, and costs money. */
export const MOST_USES = 8;
/** What takes more than this is longer work, and the user should not have to wait for it. */
const MOST_USES_WITH_DESK = 3;

/** What the web tools know about the reply they work for. */
export type WebAccess = {
  userId: string | undefined;
  /** Counts one use, or throws when there were too many. The model can use several tools at once. */
  use: () => void;
  /** The message is from Dolphin and not from the user. */
  hasBrief: boolean;
  /** Counts one page that only a mail, a file or an app leads to. False when there was one already. */
  mayOpenFromOutside: () => boolean;
};

export const webAccessSchema = z.custom<WebAccess>();

/**
 * `steps` are the finished steps of the reply, so the count goes on when the reply does. After
 * `wrapUpAt` the model is told to finish. With a desk it can hand over what takes longer.
 */
export function createWebAccess(
  userId: string | undefined,
  steps: ModelMessage[],
  { wrapUpAt, budget, hasDesk = false, hasBrief = false }: { wrapUpAt?: Date; budget?: Budget; hasDesk?: boolean; hasBrief?: boolean } = {},
): WebAccess {
  const mostUses = hasDesk ? MOST_USES_WITH_DESK : MOST_USES;
  const results = steps
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .filter((part) => part.type === "tool-result" && WEB_TOOLS.includes(part.toolName));
  let uses = results.length;
  let hasOpened = results.some((result) => FROM_OUTSIDE.test(JSON.stringify(result)));

  return {
    userId,
    hasBrief,
    mayOpenFromOutside: () => {
      const isFirst = !hasOpened;
      hasOpened = true;
      return isFirst;
    },
    use: () => {
      if (wrapUpAt && Date.now() >= wrapUpAt.getTime()) {
        throw new Error("Time is up. Finish now with what you have, and say what is missing.");
      }
      if (budget && budget.left("web") <= 0) {
        throw new Error(
          "The user has had all web searches of today. Do not try again. Answer with what you know, say plainly that you could not look it up, and that you can again after midnight.",
        );
      }
      if (uses >= mostUses) {
        throw new Error(
          hasDesk
            ? "You have used the web as often as one reply allows. When you have what the user asked for, answer now. When it takes more, say in one sentence what you are looking into, and hand it to startWork."
            : "You have used the web as often as one reply allows. Answer now with what you have, and say what is missing.",
        );
      }
      uses += 1;
    },
  };
}
