import { randomUUID } from "node:crypto";

import { UnsupportedMediaTypeException } from "@nestjs/common";
import { z } from "zod";

import { toStorable } from "../chat/chat-message.ts";
import { AttachmentService, MOST_BYTES, MOST_FILES_A_DAY } from "../files/attachment.service.ts";
import { ConnectorError } from "./connector-error.ts";

const DOWNLOAD_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;
const LONGEST_NAME = 200;

export const downloadableFileSchema = z
  .object({
    name: z.string().min(1),
    mimetype: z.string().min(1),
    s3url: z.string().url(),
  })
  .loose();

export type DownloadableFile = z.infer<typeof downloadableFileSchema>;

/** Refuses download/export before calling Composio if the user already hit the daily file limit (100 files / 24h). */
export async function assertDailyFileQuota(attachments: AttachmentService, userId: string): Promise<void> {
  if ((await attachments.countOfToday(userId)) >= MOST_FILES_A_DAY) {
    throw new ConnectorError(
      "busy",
      `Daily file limit reached (${MOST_FILES_A_DAY} files per 24 hours across uploads and downloads). Try again tomorrow.`,
    );
  }
}

/**
 * Fetches a Composio-returned file reference (`s3url`) while strictly enforcing the 20 MB per-file limit
 * and 100 files/24h quota shared with chat attachment uploads, then saves the bytes in the `Attachment` table.
 */
export async function saveDownloadedFile(
  attachments: AttachmentService,
  userId: string,
  file: DownloadableFile,
  options: { knownSizeBytes?: number; signal?: AbortSignal; displayUrl?: string; fileId?: string } = {},
): Promise<Record<string, unknown>> {
  await assertDailyFileQuota(attachments, userId);

  if (options.knownSizeBytes !== undefined && options.knownSizeBytes > MOST_BYTES) {
    throw tooLarge();
  }

  const parsedUrl = validateDownloadUrl(file.s3url);
  const timeout = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetchSafe(parsedUrl, signal);
  } catch (error) {
    if (options.signal?.aborted || error instanceof ConnectorError) throw error;
    throw new ConnectorError("unavailable", "Could not download the file content right now.", { cause: error });
  }

  if (!response.ok) {
    throw new ConnectorError("unavailable", `Could not download the file content (status ${response.status}).`);
  }

  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MOST_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }

  const bytes = await readBounded(response, MOST_BYTES);
  if (bytes.length === 0) {
    throw new ConnectorError("invalid", "The downloaded file is empty.");
  }

  const cleanName = sanitizeName(file.name);
  try {
    const saved = await attachments.add(userId, { id: randomUUID(), name: cleanName, width: null, height: null }, bytes);
    return {
      status: "downloaded",
      attachmentId: saved.id,
      ...(options.fileId ? { fileId: options.fileId } : {}),
      name: saved.name,
      kind: saved.kind,
      mimeType: file.mimetype,
      sizeBytes: saved.size,
      ...(options.displayUrl ? { displayUrl: options.displayUrl } : {}),
    };
  } catch (error) {
    if (error instanceof UnsupportedMediaTypeException) {
      throw new ConnectorError(
        "invalid",
        `Downloaded "${cleanName}" (${file.mimetype}), but this file type cannot be saved or read by Dolphin. Export as PDF, DOCX, XLSX, PPTX, TXT, CSV, Markdown, or JPEG/PNG/WebP.`,
        { cause: error },
      );
    }
    const status = typeof (error as { getStatus?: () => number }).getStatus === "function" ? (error as { getStatus: () => number }).getStatus() : undefined;
    if (status === 429) {
      throw new ConnectorError(
        "busy",
        `Daily file limit reached (${MOST_FILES_A_DAY} files per 24 hours across uploads and downloads). Try again tomorrow.`,
        { cause: error },
      );
    }
    throw new ConnectorError("unavailable", "Could not save the downloaded file to Dolphin's database.", { cause: error });
  }
}

async function fetchSafe(url: URL, signal: AbortSignal): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, { signal, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        throw new ConnectorError("unavailable", "The download address redirected too many times.");
      }
      current = validateDownloadUrl(new URL(location, current).toString());
      continue;
    }
    return response;
  }
  throw new ConnectorError("unavailable", "The download address redirected too many times.");
}

function validateDownloadUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ConnectorError("unavailable", "Google returned an invalid download address.");
  }
  if (parsed.protocol === "https:") return parsed;
  const composioBase = (process.env.COMPOSIO_BASE_URL ?? "").trim();
  if (composioBase && parsed.protocol === "http:") {
    try {
      if (parsed.origin === new URL(composioBase).origin) return parsed;
    } catch {
      // Ignore malformed env value
    }
  }
  throw new ConnectorError("unavailable", "Refused an insecure download address.");
}

async function readBounded(response: Response, limit: number): Promise<Buffer> {
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > limit) throw tooLarge();
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function tooLarge(): ConnectorError {
  return new ConnectorError(
    "invalid",
    `This file exceeds Dolphin's ${MOST_BYTES / 1024 / 1024} MB per-file size limit and cannot be downloaded or saved.`,
  );
}

function sanitizeName(name: string): string {
  const cleaned = toStorable(name).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return toStorable((cleaned || "downloaded-file").slice(0, LONGEST_NAME));
}
