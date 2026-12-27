import type { ModelMessage } from "ai";

import { LINE_TOOLS, MEMORY_TOOLS, WORK_TOOLS } from "../agent-core/tools/index.ts";
import { isWordsOfUser } from "../calls/transcript.ts";
import { progressOf } from "../chat/chat-message.ts";
import { filesOf } from "../files/attached-file.ts";
import { reportsIn } from "../jobs/reports.ts";
import type { Models } from "../prisma/contract.d.ts";

type MessageRow = Models.public_ChatMessage;

/** Everything else gives back what somebody wrote who is not the user. */
const OUR_TOOLS: string[] = ["getCurrentTime", ...WORK_TOOLS, ...MEMORY_TOOLS, ...LINE_TOOLS];
/** Nobody types this much. It is a mail or a page that they pasted. */
const LONGEST_TYPED = 1_000;
const MOST_SAID = 8;

/** What stands behind a reply when it wants to remember or forget something. */
export interface WhatWasRead {
  /** Whether there is something in it that a stranger wrote: a web page, a mail, a file. */
  isFromOthers: boolean;
  /** What the user said themselves, oldest first. */
  saidByUser: string[];
}

/** `rows` is the chat that the model reads, and `steps` what this reply has done, or what was said in this call. */
export function whatWasRead(rows: MessageRow[], steps: ModelMessage[]): WhatWasRead {
  const said = [...rows.flatMap(wordsOfUserIn), ...wordsIn(steps)];
  return {
    isFromOthers: hasResultsOfOthers(steps) || rows.some(hasOutsideWords) || said.some((text) => text.length > LONGEST_TYPED),
    saidByUser: said.slice(-MOST_SAID),
  };
}

/** Whether something in a message was written by somebody else. */
export function hasOutsideWords(row: MessageRow): boolean {
  const { steps } = progressOf(row);
  return row.sourceConnectionId !== null || filesOf(row).length > 0 || reportsIn(steps).length > 0 || hasResultsOfOthers(steps);
}

function hasResultsOfOthers(steps: ModelMessage[]): boolean {
  return steps.some(
    ({ role, content }) =>
      role === "tool" &&
      content.some((part) => part.type === "tool-result" && !part.output.type.startsWith("error") && !OUR_TOOLS.includes(part.toolName)),
  );
}

function wordsOfUserIn(row: MessageRow): string[] {
  if (row.callSeconds !== null) return wordsIn(progressOf(row).steps);
  return row.role === "user" && row.text ? [row.text] : [];
}

/** The reports of longer work are a message of the user too, and not in their words. */
function wordsIn(steps: ModelMessage[]): string[] {
  return steps.slice(reportsIn(steps).length).filter(isWordsOfUser).map(({ content }) => String(content));
}

const ADDRESS = /(?:https?:\/\/|www\.)\S+|(?<![\w@.-])(?:[\w-]+\.)+[a-z]{2,}\/\S*/giu;

/** Whether a text has a web address that the user did not write. */
export function hasNewAddress(text: string, saidByUser: string[]): boolean {
  const said = saidByUser.join("\n");
  return (text.match(ADDRESS) ?? []).some((address) => !said.includes(address.replace(/[.,;:!?)]+$/, "")));
}
