import { UnsupportedMediaTypeException } from "@nestjs/common";
import { z } from "zod";

import { toStorable } from "../chat/chat-message.ts";
import type { AttachmentService } from "../files/attachment.service.ts";
import type { FileContents } from "../files/file-contents.ts";
import { Room } from "../files/room.ts";
import { LimitReached } from "../usage/limits.ts";
import { ConnectorError } from "./connector-error.ts";

const MOST_BYTES = 20 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;
/** The runtime gives a tool 60 seconds, and some of them are gone by then. */
const READ_TIMEOUT_MS = 40_000;
const LONGEST_WAIT_MS = 20_000;
const MAX_REDIRECTS = 3;
const LONGEST_NAME = 200;
/** The runtime cuts a result at 20,000, and it is not all words. */
const LONGEST_CONTENT = 15_000;
/** Each is in memory until it is read. The model can ask for any number of them at once. */
const downloads = new Room(2, 1);

const NONE_LEFT = "The user has had as many files as one day allows. This one was not opened. Say so, and that you can open it after midnight. Do not try again.";

export const downloadableFileSchema = z
  .object({
    name: z.string().min(1),
    mimetype: z.string().min(1),
    s3url: z.string().url(),
  })
  .loose();

export type DownloadableFile = z.infer<typeof downloadableFileSchema>;

/** Refuses a file before Composio is asked for it, when the user has none left for today. */
export async function requireFilesLeft(attachments: AttachmentService, userId: string): Promise<void> {
  await attachments.requireLeft(userId).catch(explain);
}

/**
 * Fetches a file that Composio has put somewhere for us, and gives the model what is in it, in words. It is kept nowhere,
 * and counts towards the files of the day like one that the user sends.
 */
export async function readDownloadedFile(
  attachments: AttachmentService,
  userId: string,
  file: DownloadableFile,
  options: { knownSizeBytes?: number; signal?: AbortSignal; displayUrl?: string; fileId?: string } = {},
): Promise<Record<string, unknown>> {
  if (options.knownSizeBytes !== undefined && options.knownSizeBytes > MOST_BYTES) throw tooLarge();
  const url = validateDownloadUrl(file.s3url);
  const signal = options.signal ?? new AbortController().signal;
  const leave = await downloads.enter(userId, 1, AbortSignal.any([signal, AbortSignal.timeout(LONGEST_WAIT_MS)])).catch((error: unknown) => {
    if (signal.aborted) throw error;
    throw new ConnectorError("busy", "Other files are still being opened, so this one was not. Ask for it once more when you have the others.");
  });
  try {
    const bytes = await download(url, signal);
    const name = sanitizeName(file.name);
    const { kind, contents } = await attachments
      .readOnce(userId, bytes, AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]))
      .catch((error: unknown) => {
        if (signal.aborted) throw error;
        return explain(error, name, file.mimetype);
      });
    return {
      ...describe(contents),
      name,
      kind,
      sizeBytes: bytes.length,
      ...(options.fileId ? { fileId: options.fileId } : {}),
      ...(options.displayUrl ? { displayUrl: options.displayUrl } : {}),
    };
  } finally {
    leave();
  }
}

function describe(contents: FileContents): Record<string, unknown> {
  if ("problem" in contents) return { status: "not_readable", problem: contents.problem };
  const content = toStorable(contents.text.slice(0, LONGEST_CONTENT));
  const isCut = content.length < contents.text.length;
  return { status: "read", content, ...(isCut && { note: "This is only the start of it. Say so when it matters." }) };
}

/** Turns what went wrong into words for the model. */
function explain(error: unknown, name = "The file", type = "unknown"): never {
  if (error instanceof LimitReached) throw new ConnectorError("busy", NONE_LEFT, { cause: error });
  if (error instanceof UnsupportedMediaTypeException) {
    throw new ConnectorError(
      "invalid",
      `"${name}" (${type}) cannot be read. You can read PDF, DOCX, XLSX, PPTX, text, CSV, Markdown and JPEG, PNG or WebP pictures.`,
      { cause: error },
    );
  }
  // A scan is paid for by then, and would be once more.
  if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
    throw new ConnectorError("unavailable", "It takes too long to read this file here. Do not try again. Ask the user to send it in the chat.", { cause: error });
  }
  throw new ConnectorError("unavailable", "The file could not be opened right now. Try again in a minute.", { cause: error });
}

async function download(url: URL, stop: AbortSignal): Promise<Buffer> {
  try {
    const response = await fetchSafe(url, AbortSignal.any([stop, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]));
    const isTooLarge = Number(response.headers.get("content-length") ?? 0) > MOST_BYTES;
    if (!response.ok || isTooLarge) {
      await response.body?.cancel().catch(() => {});
      if (isTooLarge) throw tooLarge();
      throw new ConnectorError("unavailable", `Could not download the file content (status ${response.status}).`);
    }
    const bytes = await readBounded(response, MOST_BYTES);
    if (bytes.length === 0) throw new ConnectorError("invalid", "The downloaded file is empty.");
    return bytes;
  } catch (error) {
    if (stop.aborted || error instanceof ConnectorError) throw error;
    throw new ConnectorError("unavailable", "Could not download the file content right now.", { cause: error });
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
    `This file exceeds Dolphin's ${MOST_BYTES / 1024 / 1024} MB per-file size limit and cannot be opened.`,
  );
}

function sanitizeName(name: string): string {
  const cleaned = toStorable(name).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return toStorable((cleaned || "downloaded-file").slice(0, LONGEST_NAME));
}
