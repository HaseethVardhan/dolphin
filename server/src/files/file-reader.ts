import { Inject, Injectable } from "@nestjs/common";

import { charge, SCANNED_PAGE } from "../agent-core/providers/costs.ts";
import { toStorable } from "../chat/chat-message.ts";
import { dayOf, LimitReached } from "../usage/limits.ts";
import { type Taken, UsageService } from "../usage/usage.service.ts";
import { type FileContents, numbered, toContents } from "./file-contents.ts";
import type { FileKind } from "./file-kind.ts";
import { lookAtImage } from "./look-at-image.ts";
import { finishScan, MOST_SCANNED_PAGES, startScan } from "./read-scan.ts";
import { Room } from "./room.ts";
import { takeApart } from "./take-apart.ts";

/** The model gets a picture as text, which takes several times its size in memory. The app sends hardly more than 1 MB. */
const LARGEST_PICTURE = 10 * 1024 * 1024;
const NOT_READABLE: FileContents = { problem: "It is a scan, and its pages could not be read." };

/** What it can do only with a file that is kept: remember a scan that is paid for. */
interface Kept {
  saveScanJob: (job: string) => Promise<void>;
}

/** Finds out what is in a file, in words. */
@Injectable()
export class FileReader {
  /** Files that are open are in memory, and photos all ask the same model that writes the replies. */
  private readonly desk = new Room(6, 2);

  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  /**
   * `load` is asked for the file once it is its turn, so that those that wait take no memory. Null when the file is gone by
   * then. Throws only when it is worth trying again, such as when the model is overloaded.
   */
  async read(
    userId: string,
    kind: FileKind,
    load: () => Promise<Buffer | null>,
    signal: AbortSignal,
    kept?: Kept,
  ): Promise<FileContents | null> {
    const leave = await this.desk.enter(userId, 1, signal);
    try {
      const bytes = await load();
      return bytes && storable(await this.contentsOf(userId, kind, bytes, signal, kept));
    } finally {
      leave();
    }
  }

  private async contentsOf(userId: string, kind: FileKind, bytes: Buffer, signal: AbortSignal, kept?: Kept): Promise<FileContents> {
    if (kind === "image") {
      if (bytes.length > LARGEST_PICTURE) return { problem: "The picture is too large to be looked at." };
      return toContents(await lookAtImage(userId, bytes, signal));
    }
    const found = await takeApart(userId, kind, bytes, signal);
    return "scan" in found ? this.readScan(userId, bytes, found.scan, signal, kept) : found;
  }

  private async readScan(userId: string, bytes: Buffer, pages: number, signal: AbortSignal, kept?: Kept): Promise<FileContents> {
    if (pages > MOST_SCANNED_PAGES) {
      return { problem: `It is a scan of ${pages} pages, and only scans of up to ${MOST_SCANNED_PAGES} pages can be read.` };
    }
    let taken: Taken;
    try {
      taken = await this.usage.takeNow(userId, { scannedPages: pages });
    } catch (error) {
      if (!(error instanceof LimitReached)) throw error;
      return {
        problem: "It is a scan, and Dolphin has read as many scanned pages as one day allows. It can be read tomorrow.",
        day: dayOf(),
      };
    }
    let job: string | null = null;
    try {
      job = await startScan(bytes, signal);
    } finally {
      // Nothing was read, and that was not up to the user.
      if (!job) await this.usage.giveBack(taken);
    }
    if (!job) return NOT_READABLE;
    charge(userId, { cost: pages * SCANNED_PAGE });
    await kept?.saveScanJob(job);
    return this.finishScan(job, signal);
  }

  /** Goes on with a scan that took too long the last time. It is paid for already. */
  async finishScan(job: string, signal: AbortSignal): Promise<FileContents> {
    const pages = await finishScan(job, signal);
    return pages?.some(Boolean) ? storable(toContents(numbered(pages))) : NOT_READABLE;
  }
}

function storable(contents: FileContents): FileContents {
  return "text" in contents ? { text: toStorable(contents.text) } : contents;
}
