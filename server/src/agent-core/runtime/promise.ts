import type { ModelMessage, ToolResultPart } from "ai";

import { type CallLine, WAITING_FOR_APPROVAL } from "../tools/call.ts";
import { LOOKING_ON_A_CALL, NAMES_ON_A_CALL } from "../tools/index.ts";
import { textOf } from "./messages.ts";

/** The name of a tool is what it writes when it means to call it. */
const NAMES = new RegExp(String.raw`\b(?:${NAMES_ON_A_CALL.join("|")})\b`, "u");
/**
 * Words for doing what only a tool can do, as something that goes on, comes next or is done, and for not
 * knowing what a search may find. Any tool that worked makes them true.
 */
const PROMISES = [
  NAMES,
  /\b(?:i'?ll|i will|let me|i'?m|i am|i'?m going to|gonna)\b[^.?!]{0,60}\b(?:search|look(?:ing)?|check|find|send|put|research|pull|dig|get(?:ting)? (?:it|that|those|them)|start)(?:ing)?\b/iu,
  /(?:^|[.!?…]\s*|,\s*)(?:searching|sending|looking|checking|on it|got (?:it|them)[.,]? sending)\b/iu,
  /\b(?:sent|it'?s|it is|they'?re|put it|done)\b[^.?!]{0,30}\b(?:in|to|into) (?:the|your) chat\b/iu,
  /\b(?:i'?ll|i will|let me|i'?m|i am|i'?m going to|gonna)(?: just| now| go ahead and)* (?:e-?mail|mail|reply|forward|schedul|book|archiv|invit|post)(?:e|ing)?\b/iu,
  /(?:ढूँढ|ढूंढ|खोज|भेज|check|search|research|find|send|mail|reply|schedule|book|पता)[^।.?!]{0,30}(?:रहा हूँ|रही हूँ|रहा हूं|रही हूं|ता हूँ|ती हूँ|ता हूं|ती हूं|दूँगा|दूँगी|दूंगा|दूंगी)/iu,
  /\bi (?:don'?t|do not)\b[^.?!]{0,20}\b(?:remember|(?:have|see) (?:anything|any|it|that|this))\b/iu,
  /याद नहीं/iu,
];
/**
 * Words for having sent or changed something itself, and not for what is in a mail, such as "it was sent on Friday".
 * They are true when it was done earlier in the call.
 */
const CLAIMS = [
  /\b(?:i|i'?ve|i have|we'?ve|it'?s|it is|it has|(?:e-?mail|mail|message|reply|invite|event|meeting|post)(?:'s| is| has)?)(?: been| just| already| now)* (?:sent|e-?mailed|mailed|replied|forwarded|archived|scheduled|booked|posted|published|shared|gone out|on its way)\b/iu,
  /(?:^|[.!?…]\s*)(?:(?:yes|yep|yeah|sure|okay|ok|alright|done|all|just|already)[, ]+)*(?:sent|e-?mailed|replied|forwarded|archived|scheduled|booked|posted|published)(?: it| that| them)?(?=\s*[.!,]|\s*$|\s+to\b)/iu,
  /\b(?:added|put|created)\b[^.?!]{0,30}\b(?:to|on|in|into) (?:your|the) (?:calendar|drive|sheet|spreadsheet|docs?)\b/iu,
  /(?:भेज|(?:mail|send|reply|forward|schedule|book|post)(?: कर)?) (?:दिया|दी|चुका|चुकी)|(?:mail|send|sent|schedule|book|post) हो (?:गया|गई|चुका|चुकी)/iu,
];
/** Words for having changed what Dolphin remembers. A tool that only looked does not make them true. */
const CHANGES = [
  /\b(?:i'?ll|i will|let me|i'?m going to|gonna)\b[^.?!]{0,60}\b(?:remember|remind|mark|keep (?:it|that|this) in mind|from now on)\b/iu,
  /\b(?:i'?ve|i have|i|done),?(?: just| already| now)? (?:set|saved|cancell?ed|moved|deleted|forgotten|removed|erased)\b/iu,
  /(?:^|[.!…,]\s*)reminder (?:is |has been )?(?:set|saved|cancell?ed|moved)\b|\bgone for good\b|\b(?:it'?s|that'?s) (?:deleted|removed|gone)\b/iu,
  /(?:हटा|मिटा|भुला|delete)[^।.?!]{0,20}(?:दिया|दी|गया|गई)/iu,
  /(?:याद|reminder)[^।.?!]{0,30}(?:रखूँगा|रखूँगी|रखूंगा|रखूंगी|दूँगा|दूँगी|दूंगा|दूंगी|ऊँगा|ऊँगी|ऊंगा|ऊंगी|रहा हूँ|रही हूँ|देता हूँ|देती हूँ|दिया|दी है)/iu,
];

const DO_IT_NOW =
  "[What you said is not true yet: nothing was looked up, saved, deleted, changed or sent. Only calling the tool for it does that. Call it now and say nothing. A rule that you agreed to is saved with remember. When forget has only found what could be meant, call it again with the ids. If you have no tool for it, say in one short sentence that it was not done, because you cannot do it here. If there is really nothing left to do, answer with one word.]";
/** The same while it waits for the user. Calling the tool again would only ask them twice. */
const NOT_YET =
  "[What you said is not true yet: it waits on their screen, and nothing happens before they tap Approve. Put that right in one short sentence, and call no tool.]";

/** The same when something was done before. That may be what it means, or something that it has only just been asked for. */
const LOOK_AGAIN =
  "[Look at the list of what you asked for in their apps. If what you just said is about something that it says is done, answer with one word. If it still waits on their screen, say that. If it is not on the list, it was not done: call the tool for it now and say nothing.]";

/** These change nothing, so that one of them worked does not say that anything was sent. */
const LOOKING: string[] = ["getCurrentTime", "searchWeb", "readWebPages", "search_memory", ...LOOKING_ON_A_CALL];
/** What the memory tools say when they have changed nothing, such as `forget` when it only finds what could be meant. */
const OUTCOMES = ["saved", "deleted", "updated"];

function hasChanged({ toolName, output }: ToolResultPart): boolean {
  if (LOOKING.includes(toolName)) return false;
  if (output.type !== "json" || typeof output.value !== "object" || output.value === null) return true;
  const result = output.value as Record<string, unknown>;
  if (isWaiting(result)) return false;
  return OUTCOMES.every((outcome) => result[outcome] !== false);
}

/** The card is on the screen of the user, and that is all. */
function isWaiting(result: unknown): boolean {
  return typeof result === "object" && result !== null && "status" in result && result.status === WAITING_FOR_APPROVAL;
}

/**
 * What to tell Dolphin when a reply says that something is being done or was done, and nothing was. Null when that is
 * true. To ask whether to do it is no promise. `cards` says what came of what the call asked for before, and `asked` is
 * what the user said last.
 */
export function correctionOf(steps: ModelMessage[], { isWaiting: isAsked, isDone }: CallLine["cards"] = { isWaiting: false, isDone: false },
  asked = "",
): string | null {
  const worked = steps.flatMap(({ role, content }) =>
    role === "tool"
      ? content.filter((part): part is ToolResultPart => part.type === "tool-result" && !part.output.type.startsWith("error"))
      : [],
  );
  const words = steps.map(textOf).join(" ").replace(/[^.!?।…]*\?/gu, " ");
  const isSaid = (patterns: RegExp[]) => patterns.some((pattern) => pattern.test(words));
  const hasChangedSomething = worked.some(hasChanged);
  if (worked.length === 0 && isSaid(PROMISES)) return DO_IT_NOW;
  if (hasChangedSomething) return null;
  if (isSaid(CHANGES)) return DO_IT_NOW;
  if (!isSaid(CLAIMS)) return null;
  if (worked.some(({ output }) => output.type === "json" && isWaiting(output.value))) return NOT_YET;
  // "Did you send it?" is about what was done.
  if (isDone && !isAsked && /[?？]\s*$/u.test(asked)) return null;
  if (isDone) return LOOK_AGAIN;
  return isAsked ? NOT_YET : DO_IT_NOW;
}
