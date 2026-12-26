import { tool } from "ai";
import { z } from "zod";

/** What Dolphin can do on a voice call besides talking. Every error it throws tells the model what to do. */
export type CallLine = {
  /** Puts a message into the chat, where the user finds it after the call. */
  sendToChat: (text: string) => Promise<void>;
  /** Hangs up once everything is said. */
  endCall: () => void;
};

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
  execute: async ({ text }, { context: line }) => {
    await line.sendToChat(text);
    return { status: "It is in the chat. Say so in a few words, and do not read it out." };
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
