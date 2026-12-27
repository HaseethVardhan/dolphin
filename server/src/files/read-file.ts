import { toStorable } from "../chat/chat-message.ts";
import { type FileContents, numbered, toContents } from "./file-contents.ts";
import type { FileKind } from "./file-kind.ts";
import { lookAtImage } from "./look-at-image.ts";
import { MOST_SCANNED_PAGES, readScan } from "./read-scan.ts";
import { takeApart } from "./take-apart.ts";

/** Throws only when it is worth trying again, such as when the model is overloaded. */
export async function readFile(userId: string, kind: FileKind, bytes: Buffer, signal: AbortSignal): Promise<FileContents> {
  const contents = await contentsOf(userId, kind, bytes, signal);
  return "text" in contents ? { text: toStorable(contents.text) } : contents;
}

async function contentsOf(userId: string, kind: FileKind, bytes: Buffer, signal: AbortSignal): Promise<FileContents> {
  if (kind === "image") return toContents(await lookAtImage(bytes, signal));
  const found = await takeApart(userId, kind, bytes, signal);
  if (!("scan" in found)) return found;
  if (found.scan > MOST_SCANNED_PAGES) {
    return { problem: `It is a scan of ${found.scan} pages, and only scans of up to ${MOST_SCANNED_PAGES} pages can be read.` };
  }
  const scanned = await readScan(bytes, signal);
  return scanned?.some(Boolean) ? toContents(numbered(scanned)) : { problem: "It is a scan, and its pages could not be read." };
}
