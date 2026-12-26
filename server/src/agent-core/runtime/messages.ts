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
