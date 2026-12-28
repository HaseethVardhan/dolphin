import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { AgentError, sarvamKey } from "../agent-core/index.ts";

const ADDRESS = "https://api.sarvam.ai/doc-ai/v1/job";
/** Sarvam takes no more in one go. */
export const MOST_SCANNED_PAGES = 20;
const START_MS = 60_000;
const PATIENCE_MS = 120_000;
const ASK_EVERY_MS = 1_500;

const startedSchema = z.object({ job_id: z.string() });
const statusSchema = z.object({ status: z.string() });
const resultSchema = z.object({
  documents: z.array(
    z.object({
      pages: z
        .array(z.object({ page_num: z.number(), blocks: z.array(z.object({ text: z.string().nullish() })).nullish() }))
        .nullish(),
    }),
  ),
});

/**
 * Has Sarvam read the pictures of pages that a scanner makes, in any Indian language, and gives the name of the job. It
 * is paid for from here on, so whoever gives up has to go on with the same job. Null when Sarvam does not take it, or when
 * there is no key for it.
 */
export async function startScan(pdf: Buffer, signal: AbortSignal): Promise<string | null> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), "scan.pdf");
  form.append("output_format", "md");
  const job = await ask("parse", startedSchema, AbortSignal.any([signal, AbortSignal.timeout(START_MS)]), form);
  return job?.job_id ?? null;
}

/** One text for each page, once the job is done. Null when Sarvam could not read them, or no longer knows the job. */
export async function finishScan(job: string, signal: AbortSignal): Promise<string[] | null> {
  const until = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]);
  while (true) {
    const status = (await ask(`${job}/status`, statusSchema, until))?.status;
    if (status === "completed" || status === "partially_completed") break;
    if (status !== "pending" && status !== "running") return null;
    await delay(ASK_EVERY_MS, undefined, { signal: until });
  }
  const result = await ask(`${job}/results`, resultSchema, until);
  const pages = result?.documents.flatMap((document) => document.pages ?? []) ?? [];
  return pages
    .sort((a, b) => a.page_num - b.page_num)
    .map(({ blocks }) => (blocks ?? []).map(({ text }) => text ?? "").join("\n\n").trim());
}

async function ask<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, body?: FormData): Promise<T | null> {
  const key = sarvamKey();
  if (!key) return null;
  const response = await fetch(`${ADDRESS}/${path}`, {
    headers: { "api-subscription-key": key },
    signal,
    ...(body && { method: "POST", body }),
  });
  if (response.ok) return schema.parse(await response.json());
  await response.body?.cancel();
  if (response.status === 429 || response.status >= 500) {
    throw new AgentError("unavailable", `Sarvam could not read a scan: status ${response.status}`);
  }
  return null;
}
