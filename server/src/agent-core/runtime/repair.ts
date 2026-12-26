import type { JSONSchema7, ToolCallRepairFunction } from "ai";

import type { agentTools } from "../tools/index.ts";

/** One call as Sarvam writes it: the name, and then what goes with it. */
const CALL = /^\s*(\w+)\s*([\s\S]*?)\s*(?:<\/?tool_call>[\s\S]*)?$/;
const PAIR = /<arg_key>\s*([\s\S]*?)\s*<\/arg_key>\s*<arg_value>([\s\S]*?)(?:<\/arg_value>|$)/g;
const TAG = /<\/?arg_(?:key|value)>/g;

/**
 * Without thinking, Sarvam now and then writes a call in a way that its own server misreads: all of it ends up
 * in the name of the tool, as in "sendToChat\nMy name is Dolphin.". Left like that nothing happens, and the
 * model tells the user that it did.
 */
export const repairToolCall: ToolCallRepairFunction<typeof agentTools> = async ({ toolCall, tools, inputSchema }) => {
  const [, toolName = "", rest = ""] = CALL.exec(toolCall.toolName) ?? [];
  if (toolName === toolCall.toolName || !Object.hasOwn(tools, toolName)) return null;
  const input = isEmpty(toolCall.input) ? readInput(rest, await inputSchema({ toolName })) : toolCall.input;
  return input === null ? null : { ...toolCall, toolName, input };
};

function isEmpty(input: string): boolean {
  return /^\s*(?:\{\s*\})?\s*$/.test(input);
}

function readInput(rest: string, { properties = {} }: JSONSchema7): string | null {
  const pairs = [...rest.matchAll(PAIR)].map(([, key = "", value = ""]) => [key, readValue(value, properties[key])]);
  if (pairs.length > 0) return JSON.stringify(Object.fromEntries(pairs));
  const names = Object.keys(properties);
  if (names.length === 0) return "{}";
  const words = rest.replace(TAG, "").trim();
  // With more than one field there is no telling which one it is.
  return names.length === 1 && words ? JSON.stringify({ [names[0] ?? ""]: words }) : null;
}

function readValue(value: string, schema: JSONSchema7 | boolean | undefined): unknown {
  if (typeof schema === "object" && schema.type === "string") return value.trim();
  try {
    return JSON.parse(value);
  } catch {
    return value.trim();
  }
}
