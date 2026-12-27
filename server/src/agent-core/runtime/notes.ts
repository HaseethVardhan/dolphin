/**
 * What we tell the model in the middle of a reply. It comes as a message of the user, because a model answers those, and
 * in brackets, because the user did not write it.
 */
export const CONTINUE_INSTRUCTION =
  "[Your last message was cut off. Continue it from exactly the next character. Do not repeat anything, and do not mention this note.]";

/** Its tools are gone then. Without a word about it, it goes on calling them. */
export const ANSWER_NOW =
  "[You have worked on this as long as one reply allows, and can use no more tools. Answer now with what you have, in the language of the user. Say in one sentence what is missing, and do not mention this note.]";

export const CALL_WAS_CUT_OFF =
  "[Your last tool call was too long and was cut off, so nothing was done. Do it with much less text in one call, and add the rest with further calls.]";

export const DO_IT_NOW =
  "[What you said is not true yet: nothing was looked up, saved, deleted, changed or sent. Only calling the tool for it does that. Call it now and say nothing. A rule that you agreed to is saved with remember. When forget has only found what could be meant, call it again with the ids. If you have no tool for it, say in one short sentence that it was not done, because you cannot do it here. If there is really nothing left to do, answer with one word.]";

/** The same while it waits for the user. Calling the tool again would only ask them twice. */
export const NOT_YET =
  "[What you said is not true yet: it waits on their screen, and nothing happens before they tap Approve. Put that right in one short sentence, and call no tool.]";

/** The same when something was done before. That may be what it means, or something that it has only just been asked for. */
export const LOOK_AGAIN =
  "[Look at the list of what you asked for in their apps. If what you just said is about something that it says is done, answer with one word. If it still waits on their screen, say that. If it is not on the list, it was not done: call the tool for it now and say nothing.]";

const NOTES = [CONTINUE_INSTRUCTION, ANSWER_NOW, CALL_WAS_CUT_OFF, DO_IT_NOW, NOT_YET, LOOK_AGAIN];

/** Whether a message of the user is one of these, and the reply goes on after it. */
export function isNote(content: unknown): boolean {
  return typeof content === "string" && NOTES.some((note) => content.startsWith(note));
}
