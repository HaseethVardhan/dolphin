import { mapToolResults, type ModelMessage } from "ai";

export function textOf({ role, content }: ModelMessage): string {
  if (role !== "assistant") return "";
  if (typeof content === "string") return content;
  return content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** The same messages, with tool results of at most `length` characters. */
export function shortenToolResults(messages: ModelMessage[], length: number): ModelMessage[] {
  return mapToolResults(messages, ({ output }) => {
    if (output.type !== "text" && output.type !== "json") return undefined;
    const value = output.type === "text" ? output.value : JSON.stringify(output.value);
    if (value.length <= length) return undefined;
    return { type: "text", value: `${value.slice(0, length)}\n[The rest was cut off.]` };
  });
}

/** Three bytes a token is high for English and about right for Indian scripts, so we stay under. */
export function estimateTokens(messages: readonly ModelMessage[]): number {
  return Math.ceil(Buffer.byteLength(JSON.stringify(messages)) / 3);
}

/** The same messages, with short results of all tools but the last, when they are too much for the model. */
export function fitToolResults(
  messages: ModelMessage[],
  { mostTokens, length }: { mostTokens: number; length: number },
): ModelMessage[] {
  if (estimateTokens(messages) <= mostTokens) return messages;
  const last = messages.map(({ role }) => role).lastIndexOf("tool");
  return [...shortenToolResults(messages.slice(0, last), length), ...messages.slice(Math.max(last, 0))];
}

/** What a model writes when it means to call a tool, but has none, or loses its way. */
const TOOL_SYNTAX = /\s*(?:\(Earlier I used the tool|<\|tool_|<tool_call|<function=)[\s\S]*$/;

/** The text before the first call that was written as text. Nothing that comes after it makes sense. */
export function withoutToolSyntax(text: string): string {
  return text.replace(TOOL_SYNTAX, "");
}

/** The start of a text in one line, cut between words. */
export function shorten(text: string, length: number): string {
  const line = text.trim().replace(/\s+/g, " ");
  if (line.length <= length) return line;
  return `${line.slice(0, length).replace(/\s+\S*$/, "")}…`;
}
