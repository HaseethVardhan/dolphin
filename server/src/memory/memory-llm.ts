import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";
import { z } from "zod";

import { takeTurn } from "../agent-core/providers/pace.ts";

function createBackgroundModel() {
  const baseURL = (process.env.LLM_BASE_URL || "").trim();
  const apiKey = (process.env.LLM_API_KEY || "").trim();
  const modelId = (process.env.LLM_MODEL || "").trim();
  if (!baseURL || !apiKey || !modelId) {
    throw new Error("Missing LLM_BASE_URL, LLM_API_KEY, or LLM_MODEL for background memory job.");
  }

  // Wrap fetch to inject `reasoning_effort: null` (Sarvam's parameter to turn reasoning off).
  const sarvamFetch: typeof fetch = async (input, init) => {
    if (init?.body && typeof init.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as Record<string, unknown>;
        parsed.reasoning_effort = null;
        return fetch(input, { ...init, body: JSON.stringify(parsed) });
      } catch {
        // Fall through if body isn't JSON.
      }
    }
    return fetch(input, init);
  };

  const provider = createOpenAICompatible({
    name: "sarvam-bg",
    baseURL,
    apiKey,
    fetch: sarvamFetch,
  });
  return provider(modelId);
}

/**
 * Calls Sarvam 105B with reasoning OFF (`reasoning_effort: null`, `temperature: 0.2`)
 * for background memory jobs (spec Section 10).
 */
export async function runBackgroundJson<T>(
  system: string,
  prompt: string,
  schema: z.ZodType<T>,
  options: { temperature?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const model = createBackgroundModel();
  const { signal = new AbortController().signal } = options;
  // Replies go first when the model is busy.
  await takeTurn({ priority: "background" }, signal);
  const abortSignal = AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs ?? 60_000)]);
  const result = await generateText({
    model,
    system,
    prompt,
    temperature: options.temperature ?? 0.2,
    abortSignal,
    maxRetries: 1,
  });
  return schema.parse(JSON.parse(extractJsonBlock(result.text)));
}

/** Calls Sarvam 105B with reasoning OFF and returns plain text (e.g. for scheduled summaries). */
export async function runBackgroundText(
  system: string,
  prompt: string,
  options: { temperature?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
  const model = createBackgroundModel();
  const { signal = new AbortController().signal } = options;
  // Replies go first when the model is busy.
  await takeTurn({ priority: "background" }, signal);
  const abortSignal = AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs ?? 60_000)]);
  const result = await generateText({
    model,
    system,
    prompt,
    temperature: options.temperature ?? 0.4,
    abortSignal,
    maxRetries: 1,
  });
  return result.text.trim();
}

function extractJsonBlock(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}
