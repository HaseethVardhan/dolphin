import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";
import { z } from "zod";

import { charge, priceOf } from "../agent-core/providers/costs.ts";
import { takeTurn } from "../agent-core/providers/pace.ts";

interface Options {
  /** Whom it is for, and who is charged for it. */
  userId: string;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Somebody waits for it, so it does not stand back behind the replies. */
  isAwaited?: boolean;
}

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
  options: Options,
): Promise<T> {
  return schema.parse(JSON.parse(extractJsonBlock(await runBackgroundText(system, prompt, { temperature: 0.2, ...options }))));
}

/** Calls Sarvam 105B with reasoning OFF and returns plain text (e.g. for scheduled summaries). */
export async function runBackgroundText(
  system: string,
  prompt: string,
  { userId, temperature = 0.4, timeoutMs = 60_000, signal = new AbortController().signal, isAwaited = false }: Options,
): Promise<string> {
  const model = createBackgroundModel();
  // Replies go first when the model is busy.
  await takeTurn(!isAwaited, signal);
  const abortSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const { text, usage } = await generateText({ model, system, prompt, temperature, abortSignal, maxRetries: 1 });
  charge(userId, { cost: priceOf(usage) });
  return text.trim();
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
