import {
  type BeforeApplicationShutdown,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { waitUntil } from "@prisma/compute";

import { AgentError, classifyFailure } from "../agent-core/index.ts";
import type { MessageRow } from "../chat/chat-message.ts";
import { type AttachedFile, type FileInfo, filesOf } from "./attached-file.ts";
import { AttachmentStore } from "./attachment.store.ts";
import type { FileContents } from "./file-contents.ts";
import { type FileKind, kindOf } from "./file-kind.ts";
import { readFile } from "./read-file.ts";

/** Reading one costs money, and keeping one takes room. */
export const MOST_FILES_A_DAY = 100;
/** The app knows the same limit, and tells the user before it sends anything. */
export const MOST_BYTES = 20 * 1024 * 1024;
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
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private tidying: Promise<void> | undefined;

  constructor(@Inject(AttachmentStore) private readonly store: AttachmentStore) {}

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
      await this.store.finishDeleting(this.shutdown.signal);
      const moved = await this.store.moveToBucket(this.shutdown.signal);
      if (moved > 0) this.logger.log(`Moved ${moved} files from Postgres to the bucket`);
    } catch (error) {
      if (this.shutdown.signal.aborted) return;
      this.logger.warn(`Could not bring the bucket in line, and will try again: ${String(error)}`);
    }
  }

  countOfToday(userId: string): Promise<number> {
    return this.store.countOfToday(userId);
  }

  /** The app may send a file twice, when it did not hear that the first one arrived. */
  async add(userId: string, { id, name, width, height }: NewFile, bytes: Buffer): Promise<FileInfo> {
    const known = await this.store.info(userId, id);
    if (known) return known;

    const kind = kindOf(bytes);
    if (!kind) throw new UnsupportedMediaTypeException("This kind of file cannot be read.");
    if ((await this.store.countOfToday(userId)) >= MOST_FILES_A_DAY) {
      throw new HttpException("That is enough files for one day.", HttpStatus.TOO_MANY_REQUESTS);
    }
    const size = kind === "image" ? { width, height } : { width: null, height: null };
    const file: FileInfo = { id, name, kind, size: bytes.length, ...size };
    try {
      await this.store.create(userId, file, bytes);
    } catch (error) {
      if (error instanceof AgentError) {
        this.logger.warn(`Could not keep file ${id}: ${error.message}`);
        throw new ServiceUnavailableException("Try again in a moment.", { cause: error });
      }
      // The same file arrived twice at the same moment, or the id is taken.
      const other = await this.store.info(userId, id);
      if (other) return other;
      throw new ConflictException("This file could not be kept.", { cause: error });
    }

    waitUntil(Promise.allSettled([this.read(userId, id, { kind, bytes }), this.store.deleteOldDrafts()]));
    return file;
  }

  find(userId: string, id: string) {
    return this.store.bytes(userId, id);
  }

  remove(userId: string, id: string): Promise<void> {
    return this.store.deleteDraft(userId, id);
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
        await this.store.saveFiles(row.id, read);
        return { ...row, attachments: JSON.parse(JSON.stringify(read)) };
      }),
    );
  }

  /** Once at a time for each file, however many ask. */
  private read(userId: string, id: string, file?: { kind: FileKind; bytes: Buffer }): Promise<FileContents> {
    const reading =
      this.reading.get(id) ?? this.open(userId, id, file).finally(() => this.reading.delete(id));
    this.reading.set(id, reading);
    return reading;
  }

  private async open(userId: string, id: string, file?: { kind: FileKind; bytes: Buffer }): Promise<FileContents> {
    if (!file) {
      const known = await this.store.contents(id);
      if (known) return known;
      const kept = await this.store.bytes(userId, id);
      if (!kept) return NOT_READ;
      file = { kind: kept.kind as FileKind, bytes: kept.bytes };
    }
    const startedAt = Date.now();
    let contents: FileContents;
    try {
      contents = await readFile(userId, file.kind, file.bytes, this.shutdown.signal);
    } catch (error) {
      // What waits between two tries ends like this when its time is up. The next time it may be faster.
      const isTooSlow = error instanceof Error && error.name === "AbortError";
      const failure = isTooSlow ? new AgentError("unavailable", "It took too long") : error;
      const { message, isRetryable } = classifyFailure(failure);
      this.logger.warn(`Could not read file ${id}: ${message}`);
      if (isRetryable || this.shutdown.signal.aborted) throw failure;
      contents = NOT_READ;
    }
    await this.store.saveContents(id, contents);
    this.logger.log(
      `Read file ${id}, ${file.kind} of ${file.bytes.length} bytes, in ${Date.now() - startedAt} ms: ${"text" in contents ? `${contents.text.length} characters` : contents.problem}`,
    );
    return contents;
  }
}

/** The file is still read to the end, for whoever asks next. */
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
