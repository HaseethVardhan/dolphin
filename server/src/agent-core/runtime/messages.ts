import { extractSummary, mapToolResults, type ModelMessage, splitMessages } from "ai";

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

/** Digits, signs, emoji, and scripts that write a word in one or two characters. */
const DENSE = /[\d\p{P}\p{S}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/**
 * How much of the window the messages take. Sarvam refuses a request by a count of its own, a token for
 * every 4 bytes. That is a little high for English and twice too high for Indian scripts, but it decides.
 * Only prices and links really take more: close to one token for each digit and sign.
 */
export function estimateTokens(messages: readonly ModelMessage[]): number {
  const text = JSON.stringify(messages);
  const dense = text.match(DENSE)?.length ?? 0;
  return Math.ceil(Math.max(Buffer.byteLength(text) / 4, dense + (text.length - dense) / 4.8));
}

/** Results of tools are not made shorter than this. */
const SHORT_RESULT = 2_000;

/**
 * The messages to send, in at most about `mostTokens`. What matters least goes first: the results of
 * earlier tools, then the oldest messages of the chat, then the latest results. The summary of the chat
 * and the question always stay. `turn` is what the reply has done so far.
 */
export function fitContext(
  history: ModelMessage[],
  turn: ModelMessage[],
  mostTokens: number,
): ModelMessage[] {
  const all = [...history, ...turn];
  if (estimateTokens(all) <= mostTokens) return all;

  const last = turn.map(({ role }) => role).lastIndexOf("tool");
  const earlier = shortenToolResults(turn.slice(0, Math.max(last, 0)), SHORT_RESULT);
  const latest = turn.slice(Math.max(last, 0));
  const { summary, messages } = extractSummary(shortenToolResults(history, SHORT_RESULT));
  const kept = [...(summary ? [summary] : []), ...earlier];
  const { recent } = splitMessages({
    messages,
    maxRecentTokens: Math.max(0, mostTokens - estimateTokens([...kept, ...latest])),
    countTokens: estimateTokens,
  });

  // What is left has to start with a question, or the model takes the answer for its own idea.
  const start = Math.max(recent.findIndex(({ role }) => role === "user"), 0);
  const withLatest = (results: ModelMessage[]) => [
    ...(summary ? [summary] : []),
    ...recent.slice(start),
    ...earlier,
    ...results,
  ];
  let length = longestToolResult(latest);
  let fitted = withLatest(latest);
  while (length > SHORT_RESULT && estimateTokens(fitted) > mostTokens) {
    length = Math.max(SHORT_RESULT, Math.floor(length / 2));
    fitted = withLatest(shortenToolResults(latest, length));
  }
  return fitted;
}

function longestToolResult(messages: ModelMessage[]): number {
  const results = messages.flatMap(({ role, content }) =>
    role === "tool" ? content.map((part) => JSON.stringify(part).length) : [],
  );
  return Math.max(0, ...results);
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
