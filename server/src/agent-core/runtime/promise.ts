import type { ModelMessage } from "ai";

import { textOf } from "./messages.ts";

/** The name of a tool is what it writes when it means to call it. */
const NAMES = /\b(?:endCall|sendToChat|startWork|stopWork|searchWeb|readWebPages)\b/u;
/** Words for doing what only a tool can do, as something that goes on, comes next or is done. */
const PROMISES = [
  /\b(?:i'?ll|i will|let me|i'?m|i am|i'?m going to|gonna)\b[^.?!]{0,60}\b(?:search|look(?:ing)?|check|find|send|put|research|pull|dig|get(?:ting)? (?:it|that|those|them)|start)(?:ing)?\b/iu,
  /(?:^|[.!?…]\s*|,\s*)(?:searching|sending|looking|checking|on it|got (?:it|them)[.,]? sending)\b/iu,
  /\b(?:sent|it'?s|it is|they'?re|put it|done)\b[^.?!]{0,30}\b(?:in|to|into) (?:the|your) chat\b/iu,
  /(?:ढूँढ|ढूंढ|खोज|भेज|check|search|research|find|send|पता)[^।.?!]{0,30}(?:रहा हूँ|रही हूँ|रहा हूं|रही हूं|ता हूँ|ती हूँ|ता हूं|ती हूं|दिया|दूँगा|दूँगी)/iu,
];

export const DO_IT_NOW =
  "[You said that you do this, but nothing happened, because you did not call the tool for it. Call it now and say nothing. If there is really nothing left to do, answer with one word.]";

/** Whether a reply says that something is being done, and nothing was. A call that failed did nothing. */
export function isOnlyPromised(steps: ModelMessage[]): boolean {
  const hasActed = steps.some(
    ({ role, content }) =>
      role === "tool" && content.some((part) => part.type === "tool-result" && !part.output.type.startsWith("error")),
  );
  const words = steps.map(textOf).join(" ");
  return !hasActed && [NAMES, ...PROMISES].some((promise) => promise.test(words));
}
