import { z } from "zod";

import { ConnectorError } from "./connector-error.ts";

export function defined<T extends Record<string, unknown>>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** What comes back is not ours. An answer that we do not know must not pass for an empty result. */
export function parseResponse<T>(label: string, schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const where = parsed.error.issues.map(({ path }) => path.join(".")).join(", ");
  throw new ConnectorError("unavailable", `${label} gave an answer that Dolphin does not understand (${where}).`);
}

const NOISE_KEYS = new Set(["etag", "kind", "display_url", "composio_execution_message"]);

/** Strips redundant Google/Composio metadata recursively so tool output stays compact for the model. */
export function stripNoise<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripNoise) as T;
  if (typeof value !== "object" || value === null) return value;
  const cleaned: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (NOISE_KEYS.has(key) || entry === undefined || entry === null) continue;
    cleaned[key] = stripNoise(entry);
  }
  return cleaned as T;
}

export function targetIdOf(result: unknown): string | null {
  if (typeof result !== "object" || result === null) return null;
  const record = result as Record<string, unknown>;
  for (const key of ["id", "post_id", "fileId", "file_id", "documentId", "document_id", "spreadsheetId", "spreadsheet_id"]) {
    if (typeof record[key] === "string") return record[key] as string;
  }
  for (const key of ["response_data", "data", "file", "document", "spreadsheet"]) {
    const nested = record[key];
    if (typeof nested === "object" && nested !== null) {
      const inner = targetIdOf(nested);
      if (inner) return inner;
    }
  }
  return null;
}

export function uncertainChange(serviceName: string, cause?: unknown): ConnectorError {
  return new ConnectorError(
    "uncertain",
    `It is not known whether this change went through. Do not repeat it automatically. Tell the user to check ${serviceName}.`,
    { cause },
  );
}
