import type { Readable } from "node:stream";

import {
  type BeforeApplicationShutdown,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { waitUntil } from "@prisma/compute";

import { AgentError, classifyFailure } from "../agent-core/index.ts";
import type { MessageRow } from "../chat/chat-message.ts";
import { dayOf, LimitReached, mostOf } from "../usage/limits.ts";
import { UsageService } from "../usage/usage.service.ts";
import { type AttachedFile, type FileInfo, filesOf } from "./attached-file.ts";
import { AttachmentStore } from "./attachment.store.ts";
import type { FileContents } from "./file-contents.ts";
import { type FileKind, isOldOffice, kindOf } from "./file-kind.ts";
import { FileReader } from "./file-reader.ts";
import { Room } from "./room.ts";

const MB = 1024 * 1024;
/** What can be in memory at a time of files that arrive and of those that go out, and how many of one user. */
const ARRIVING = { bytes: 120 * MB, files: 2 };
const SENDING = { bytes: 64 * MB, files: 6 };
/** The app gives up after 4 minutes. */
const LONGEST_WAIT_MS = 3 * 60_000;
const TIDY_EVERY_MS = 30_000;
const NOT_READ: FileContents = { problem: "Something went wrong while it was opened." };

export interface NewFile {
  id: string;
  name: string;
  width: number | null;
  height: number | null;
}

/**
 * Keeps the files that users send, and finds out what is in them. A file is read as soon as it is there, while
 * the user still writes, so a reply hardly ever waits for it. If the server stops, the reply reads it again.
 */
@Injectable()
export class AttachmentService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(AttachmentService.name);
  private readonly reading = new Map<string, Promise<FileContents>>();
  private readonly arriving = new Room(ARRIVING.bytes, ARRIVING.files);
  private readonly sending = new Room(SENDING.bytes, SENDING.files);
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private tidying: Promise<void> | undefined;

  constructor(
    @Inject(AttachmentStore) private readonly store: AttachmentStore,
    @Inject(FileReader) private readonly reader: FileReader,
    @Inject(UsageService) private readonly usage: UsageService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tidy(), TIDY_EVERY_MS);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.shutdown.abort();
    clearInterval(this.timer);
    await Promise.allSettled([...this.reading.values(), this.tidying]);
  }

  /** Brings the bucket in line with Postgres. Several servers can do it at once, and it can stop anywhere. */
  tidy(): Promise<void> {
    this.tidying ??= this.finishAndMove().finally(() => (this.tidying = undefined));
    return this.tidying;
  }

  private async finishAndMove(): Promise<void> {
    try {
      await this.store.deleteOldDrafts();
      await this.store.finishDeleting(this.shutdown.signal);
      const moved = await this.store.moveToBucket(this.shutdown.signal);
      if (moved > 0) this.logger.log(`Moved ${moved} files from Postgres to the bucket`);
    } catch (error) {
      if (this.shutdown.signal.aborted) return;
      this.logger.warn(`Could not bring the bucket in line, and will try again: ${String(error)}`);
    }
  }

  /**
   * Whether a file of this size may come, asked before any of it is read. Throws when not. Gives the file when it is here
   * already: the app may send one twice, when it did not hear that the first one arrived.
   */
  async mayAdd(userId: string, id: string, bytes: number): Promise<FileInfo | null> {
    const known = await this.store.info(userId, id);
    if (known) return known;
    const { mostBytes } = this.store;
    if (bytes > mostBytes) throw tooLarge(mostBytes);
    await this.usage.mayBegin(userId);
    await this.requireLeft(userId, bytes);
    await this.store.requireRoom(userId, id, bytes);
    return null;
  }

  /** Throws when the day has no room for one more file of this size. Takes nothing yet. */
  async requireLeft(userId: string, bytes = 0): Promise<void> {
    const budget = await this.usage.budgetFor(userId);
    for (const [kind, amount] of [["files", 1], ["fileBytes", bytes]] as const) {
      const left = budget.left(kind);
      if (left < amount) throw new LimitReached(kind, mostOf(kind), mostOf(kind) - left);
    }
  }

  /** Waits until a file of this size may be in memory. Call what it gives when it no longer is. */
  enterToAdd(userId: string, bytes: number): Promise<() => void> {
    return this.enter(this.arriving, userId, bytes);
  }

  private async enter(room: Room, userId: string, bytes: number): Promise<() => void> {
    const patience = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(LONGEST_WAIT_MS)]);
    try {
      return await room.enter(userId, bytes, patience);
    } catch (error) {
      throw new ServiceUnavailableException("Many files are on their way. Try again in a moment.", { cause: error });
    }
  }

  async add(userId: string, { id, name, width, height }: NewFile, bytes: Buffer): Promise<FileInfo> {
    const kind = kindOf(bytes);
    if (!kind) throw notReadable(bytes);
    const size = kind === "image" ? { width, height } : { width: null, height: null };
    const file: FileInfo = { id, name, kind, size: bytes.length, ...size };
    try {
      await this.store.create(userId, file, bytes);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof AgentError) {
        this.logger.warn(`Could not keep file ${id}: ${error.message}`);
        throw new ServiceUnavailableException("Try again in a moment.", { cause: error });
      }
      // Another user has a file with this id.
      throw new ConflictException("This file could not be kept.", { cause: error });
    }

    waitUntil(this.read(userId, id).catch(() => {}));
    return file;
  }

  /** What is in a file that Dolphin has fetched from an app of the user. It is kept nowhere: the words are in the reply. */
  async readOnce(userId: string, bytes: Buffer, signal: AbortSignal): Promise<{ kind: FileKind; contents: FileContents }> {
    const kind = kindOf(bytes);
    if (!kind) throw notReadable(bytes);
    const taken = await this.usage.takeNow(userId, { files: 1, fileBytes: bytes.length });
    try {
      const contents = await this.reader.read(userId, kind, async () => bytes, AbortSignal.any([signal, this.shutdown.signal]));
      return { kind, contents: contents ?? NOT_READ };
    } catch (error) {
      await this.usage.giveBack(taken);
      throw error;
    }
  }

  info(userId: string, id: string): Promise<FileInfo | null> {
    return this.store.info(userId, id);
  }

  /** A file on its way to the app, and what to call when it is over. Null when it is gone. */
  async open(userId: string, id: string): Promise<{ body: Readable; leave: () => void } | null> {
    const file = await this.store.open(userId, id);
    if (!file) return null;
    const leave = await this.enter(this.sending, userId, file.held);
    try {
      const body = await file.body();
      if (body) return { body, leave };
    } catch (error) {
      leave();
      throw error;
    }
    leave();
    return null;
  }

  remove(userId: string, id: string): Promise<void> {
    return this.store.deleteDraft(userId, id);
  }

  removeSent(userId: string, before: Date): Promise<{ deleted: number; bytes: number }> {
    return this.store.deleteSent(userId, before);
  }

  /**
   * The same messages, with what is in their files. Throws when the files of the last message of the user cannot
   * be read right now: that is what the reply is about. An older one can be left for later.
   */
  async readAll(rows: MessageRow[], signal: AbortSignal): Promise<MessageRow[]> {
    const latest = rows.filter(({ role }) => role === "user").at(-1);
    return Promise.all(
      rows.map(async (row) => {
        const files = filesOf(row);
        if (files.every(({ contents }) => contents)) return row;
        const read = await Promise.all(
          files.map(async (file): Promise<AttachedFile> => {
            if (file.contents) return file;
            try {
              // Before it is read: nobody would hear when that fails, and that ends the server.
              signal.throwIfAborted();
              return { ...file, contents: await unlessAborted(this.read(row.userId, file.id), signal) };
            } catch (error) {
              if (row === latest || signal.aborted) throw error;
              return file;
            }
          }),
        );
        // What is only true today is asked for again tomorrow.
        await this.store.saveFiles(row.id, read.map((file) => (isForToday(file.contents) ? { ...file, contents: undefined } : file)));
        return { ...row, attachments: JSON.parse(JSON.stringify(read)) };
      }),
    );
  }

  /** Once at a time for each file, however many ask. */
  private read(userId: string, id: string): Promise<FileContents> {
    const reading = this.reading.get(id) ?? this.find(userId, id).finally(() => this.reading.delete(id));
    this.reading.set(id, reading);
    return reading;
  }

  private async find(userId: string, id: string): Promise<FileContents> {
    const file = await this.store.state(userId, id);
    if (!file) return NOT_READ;
    const { kind, contents: known, scanJob } = file;
    if (known && !(isForToday(known) && known.day !== dayOf())) return known;

    const { signal } = this.shutdown;
    const startedAt = Date.now();
    let contents: FileContents;
    try {
      const found = scanJob
        ? await this.reader.finishScan(scanJob, signal)
        : await this.reader.read(userId, kind, async () => (await this.store.bytes(userId, id))?.bytes ?? null, signal, {
            saveScanJob: (job) => this.store.saveScanJob(id, job),
          });
      if (!found) return NOT_READ;
      contents = found;
    } catch (error) {
      // What waits between two tries ends like this when its time is up. The next time it may be faster.
      const isTooSlow = error instanceof Error && error.name === "AbortError";
      const failure = isTooSlow ? new AgentError("unavailable", "It took too long") : error;
      const { message, isRetryable } = classifyFailure(failure);
      this.logger.warn(`Could not read file ${id}: ${message}`);
      if (isRetryable || signal.aborted) throw failure;
      contents = NOT_READ;
    }
    await this.store.saveContents(id, contents);
    this.logger.log(
      `Read file ${id}, ${kind}, in ${Date.now() - startedAt} ms: ${"text" in contents ? `${contents.text.length} characters` : contents.problem}`,
    );
    return contents;
  }
}

function isForToday(contents: FileContents | undefined): contents is { problem: string; day: string } {
  return contents !== undefined && "day" in contents;
}

function tooLarge(most: number): PayloadTooLargeException {
  return new PayloadTooLargeException({
    statusCode: 413,
    code: "too_large",
    message: `This file is too large. A file can have up to ${most / MB} MB.`,
    mostMb: most / MB,
  });
}

function notReadable(bytes: Buffer): UnsupportedMediaTypeException {
  const isOld = isOldOffice(bytes);
  return new UnsupportedMediaTypeException({
    statusCode: 415,
    code: isOld ? "old_or_locked" : "not_readable",
    message: isOld
      ? "This file has a password, or is from an old version of Office. Save a copy without a password as .docx, .xlsx, .pptx or PDF."
      : "This kind of file cannot be read.",
  });
}

/** The file is still read to the end, for whoever asks next. */
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
