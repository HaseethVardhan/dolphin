import type { ModelMessage } from "ai";

import { textOf } from "../agent-core/index.ts";

/** What stands in brackets is for the model, and nobody said it. */
export function isWordsOfUser({ role, content }: ModelMessage): boolean {
  return role === "user" && typeof content === "string" && !content.startsWith("[");
}

/** What both sides said, as words. */
export function transcriptOf(said: ModelMessage[]): string {
  return said
    .flatMap((message) => {
      if (message.role === "user" && !isWordsOfUser(message)) return [];
      const text = message.role === "user" ? String(message.content) : textOf(message);
      if (!text || message.role === "tool") return [];
      return [`${message.role === "user" ? "User" : "Dolphin"}: ${text}`];
    })
    .join("\n");
}
