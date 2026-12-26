import type { ModelMessage } from "ai";
import { z } from "zod";

const WEB_TOOLS = ["searchWeb", "readWebPages"];
/** Each use adds up to 6,000 tokens to what the model has to read, and costs money. */
const MOST_USES = 8;
/** What takes more than this is longer work, and the user should not have to wait for it. */
const MOST_USES_WITH_DESK = 3;

/** What the web tools know about the reply they work for. */
export type WebAccess = {
  userId: string | undefined;
  /** Counts one use, or throws when there were too many. The model can use several tools at once. */
  use: () => void;
};

export const webAccessSchema = z.custom<WebAccess>();

/**
 * `steps` are the finished steps of the reply, so the count goes on when the reply does. After
 * `wrapUpAt` the model is told to finish. With a desk it can hand over what takes longer.
 */
export function createWebAccess(
  userId: string | undefined,
  steps: ModelMessage[],
  { wrapUpAt, hasDesk = false }: { wrapUpAt?: Date; hasDesk?: boolean } = {},
): WebAccess {
  const mostUses = hasDesk ? MOST_USES_WITH_DESK : MOST_USES;
  let uses = steps
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .filter((part) => part.type === "tool-result" && WEB_TOOLS.includes(part.toolName)).length;

  return {
    userId,
    use: () => {
      if (wrapUpAt && Date.now() >= wrapUpAt.getTime()) {
        throw new Error("Time is up. Finish now with what you have, and say what is missing.");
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
