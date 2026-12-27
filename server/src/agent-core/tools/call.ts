import { tool } from "ai";
import { z } from "zod";

import { withoutMadeUpLinks } from "./known-addresses.ts";

/** What Dolphin can do on a voice call besides talking. Every error it throws tells the model what to do. */
export type CallLine = {
  /** Puts a message into the chat, where the user finds it after the call. */
  sendToChat: (text: string) => Promise<void>;
  /** Hangs up once everything is said. */
  endCall: () => void;
  /**
   * Takes one thing that waits for the user off their screen, or all of them, and does none of it. Returns what each was
   * about.
   */
  dropCard: (id?: string) => Promise<string[]>;
  /** What came of the changes in the user's apps that this call has asked for. */
  cards: {
    /** One still waits on their screen, or is being done. */
    isWaiting: boolean;
    /** At least one was done, so it may say that. */
    isDone: boolean;
  };
};

/** The status of a tool that has put a card on the screen of the user, and has not done anything yet. */
export const WAITING_FOR_APPROVAL = "waiting_for_approval";

const callLineSchema = z.custom<CallLine>();

export const sendToChat = tool({
  description: [
    "Write something into the user's chat while you talk. Nothing that is said in a call shows up there by itself.",
    'Use it when the user asks to have something sent, written down or put in the chat. When they say "send it" or "send that here", they mean what you just told them, so write out all of it, with what you know besides. Use it too for what nobody can remember from hearing it, such as an address, a recipe or a list they asked for.',
  ].join(" "),
  inputSchema: z.object({
    text: z
      .string()
      .trim()
      .min(1)
      .describe("The whole message, ready to read on a phone. Markdown and links are fine here."),
  }),
  contextSchema: callLineSchema,
  execute: async ({ text }, { context: line, messages }) => {
    // In later replies, what stands in the chat counts as given.
    await line.sendToChat(withoutMadeUpLinks(text, messages));
    return { status: "It is in the chat. Say so in a few words, and do not read it out." };
  },
});

export const dropCard = tool({
  description:
    "Take something that waits for the user's approval off their screen, because they do not want it any more. Nothing of it is done. When they only want it changed, do not use this: use the tool for it again with the change.",
  inputSchema: z.object({
    id: z.string().optional().describe("The id of the card. Leave it out to take away all of them."),
  }),
  contextSchema: callLineSchema,
  execute: async ({ id }, { context: line }) => {
    const dropped = await line.dropCard(id);
    return dropped.length > 0
      ? { dropped, status: "Off their screen. Nothing of it was done." }
      : { dropped, status: "Nothing like that is on their screen any more. It may be done already." };
  },
});

export const endCall = tool({
  description:
    "Hang up. Only when the user says goodbye or asks you to end the call. Say a short goodbye in the same step.",
  inputSchema: z.object({}),
  contextSchema: callLineSchema,
  execute: (_input, { context: line }) => {
    line.endCall();
    return { status: "The call ends after your goodbye." };
  },
});
