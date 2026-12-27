import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { z } from "zod";

const modelEnvSchema = z.object({
  LLM_BASE_URL: z.url({ protocol: /^https?$/ }),
  LLM_API_KEY: z.string().trim().min(1),
  LLM_MODEL: z.string().trim().min(1),
});

export function resolveModel(): Exclude<LanguageModel, string> {
  const parsed = modelEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Missing or invalid environment variables: ${names}. Set them in server/.env.`);
  }

  const { LLM_BASE_URL, LLM_API_KEY, LLM_MODEL } = parsed.data;
  const provider = createOpenAICompatible({
    name: "llm",
    baseURL: LLM_BASE_URL,
    apiKey: LLM_API_KEY,
    includeUsage: true,
  });
  return provider(LLM_MODEL);
}
