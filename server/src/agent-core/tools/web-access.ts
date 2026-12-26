import type { ModelMessage } from "ai";
import { z } from "zod";

const WEB_TOOLS = ["searchWeb", "readWebPages"];
/** Each use adds up to 6,000 tokens to what the model has to read, and costs money. */
const USES_PER_REPLY = 8;

/** What the web tools know about the reply they work for. */
export type WebAccess = {
  userId: string | undefined;
  /** Counts one use, or throws when there were too many. The model can use several tools at once. */
  use: () => void;
};

export const webAccessSchema = z.custom<WebAccess>();

/** `steps` are the finished steps of the reply, so the count goes on when the reply does. */
export function createWebAccess(userId: string | undefined, steps: ModelMessage[]): WebAccess {
  let uses = steps
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .filter((part) => part.type === "tool-result" && WEB_TOOLS.includes(part.toolName)).length;

  return {
    userId,
    use: () => {
      if (uses >= USES_PER_REPLY) {
        throw new Error(
          "You have used the web as often as one reply allows. Answer now with what you have, and say what is missing.",
        );
      }
      uses += 1;
    },
  };
}
