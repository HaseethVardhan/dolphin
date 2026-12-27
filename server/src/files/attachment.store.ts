import { ConflictException, Inject, Injectable } from "@nestjs/common";

import type { Models } from "../prisma/contract.d.ts";
import { PrismaService } from "../prisma.service.ts";
import type { Orm } from "../prisma/user-lock.ts";
import { type AttachedFile, type FileInfo, toFileInfo } from "./attached-file.ts";
import { asBuffer, type Bucket, LONGEST_REQUEST_MS, openBucket } from "./bucket.ts";
import type { FileContents } from "./file-contents.ts";

type AttachmentRow = Models.public_Attachment;

const DAY_MS = 24 * 60 * 60_000;
/** Until then an upload that began before the file was deleted may still arrive. */
const DELETE_AFTER_MS = 2 * LONGEST_REQUEST_MS;
const DELETE_AT_ONCE = 20;

/**
 * The files that users send. Postgres knows of every file, and what is in it is in the bucket. The row comes
 * first and goes last, so the bucket never has a file that nobody knows of. Without a bucket all is in Postgres.
 */
@Injectable()
export class AttachmentStore {
  private readonly bucket: Bucket | null = openBucket();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Null when there is no such file, or not all of it has arrived. Never loads what is in it. */
  async info(userId: string, id: string): Promise<FileInfo | null> {
    const row = await this.arrived()
      .where({ id, userId })
      .select("id", "name", "kind", "size", "width", "height")
      .first();
    return row && toFileInfo(row as FileInfo);
  }

  /** Again for one that did not arrive the first time. */
  async create(userId: string, file: FileInfo, bytes: Buffer): Promise<void> {
    if (!this.bucket) {
      await this.attachments().create({ ...file, userId, place: "database", bytes: new Uint8Array(bytes) });
      return;
    }
    const upload = { id: file.id, userId, place: "uploading", deletedAt: null } as const;
    try {
      await this.attachments().create({ ...file, ...upload });
    } catch (error) {
      // It counts from now, or one from yesterday would be deleted as an old draft.
      const isAgain = await this.attachments().where(upload).updateAndCount({ ...file, createdAt: new Date() });
      if (!isAgain) throw error;
    }
    await this.bucket.put(keyOf(upload), bytes);
    // None when it was deleted meanwhile, or when the same file arrived twice at the same moment.
    await this.attachments().where(upload).updateAndCount({ place: "bucket" });
  }

  async bytes(userId: string, id: string): Promise<Pick<AttachmentRow, "kind" | "name"> & { bytes: Buffer } | null> {
    const row = await this.arrived().where({ id, userId }).select("kind", "name", "place", "bytes").first();
    if (!row) return null;
    const bytes = row.place === "bucket" ? await this.bucketOrFail().get(keyOf({ id, userId })) : row.bytes;
    return bytes && { kind: row.kind, name: row.name, bytes: asBuffer(bytes) };
  }

  async contents(id: string): Promise<FileContents | null> {
    const row = await this.attachments().where({ id }).select("contents").first();
    return (row?.contents ?? null) as FileContents | null;
  }

  async saveContents(id: string, contents: FileContents): Promise<void> {
    await this.arrived().where({ id }).updateAndCount({ contents: { ...contents } });
  }

  /** One that was sent belongs to the chat, and stays. */
  async deleteDraft(userId: string, id: string): Promise<void> {
    await this.attachments().where({ id, userId, messageId: null, deletedAt: null }).updateAndCount(deleted());
  }

  async deleteOldDrafts(): Promise<void> {
    await this.attachments()
      .where({ messageId: null, deletedAt: null })
      .where((a) => a.createdAt.lt(new Date(Date.now() - DAY_MS)))
      .updateAndCount(deleted());
  }

  /** Takes what was deleted out of the bucket too. What fails is still there the next time. */
  async finishDeleting(signal: AbortSignal): Promise<void> {
    const { bucket } = this;
    while (!signal.aborted) {
      const longAgo = this.attachments().where((a) => a.deletedAt.lt(new Date(Date.now() - DELETE_AFTER_MS)));
      // Nobody can say that a file is gone from a bucket that is no longer set up.
      const rows = await (bucket ? longAgo : longAgo.where({ place: "database" }))
        .select("id", "userId")
        .limit(DELETE_AT_ONCE)
        .all();
      if (rows.length === 0) return;
      // Wherever its place is: it may have been on its way there.
      if (bucket) await Promise.all(rows.map((row) => bucket.delete(keyOf(row), signal)));
      await this.attachments().where((a) => a.id.in(rows.map(({ id }) => id))).deleteAndCount();
    }
  }

  /** Moves what is still in Postgres, one at a time. Gives how many. */
  async moveToBucket(signal: AbortSignal): Promise<number> {
    const { bucket } = this;
    let moved = 0;
    while (bucket && !signal.aborted) {
      const row = await this.attachments()
        .where({ place: "database", deletedAt: null })
        .select("id", "userId", "bytes")
        .first();
      if (!row?.bytes) break;
      await bucket.put(keyOf(row), asBuffer(row.bytes), signal);
      // Not when it was deleted meanwhile.
      moved += await this.attachments()
        .where({ id: row.id, place: "database", deletedAt: null })
        .updateAndCount({ place: "bucket", bytes: null });
    }
    return moved;
  }

  async countOfToday(userId: string): Promise<number> {
    const { count } = await this.arrived()
      .where({ userId })
      .where((a) => a.createdAt.gte(new Date(Date.now() - DAY_MS)))
      .aggregate((all) => ({ count: all.count() }));
    return count;
  }

  /** Lets the message keep what is in its files, so that whoever reads the chat has it at once. */
  async saveFiles(messageId: string, files: AttachedFile[]): Promise<void> {
    await this.prisma.db.orm.public.ChatMessage.where({ id: messageId }).updateAndCount({
      attachments: toJson(files),
    });
  }

  private attachments() {
    return this.prisma.db.orm.public.Attachment;
  }

  private arrived() {
    return arrived(this.prisma.db);
  }

  private bucketOrFail(): Bucket {
    if (!this.bucket) throw new Error("This file is in a bucket, and none is set up. Set the R2_ settings.");
    return this.bucket;
  }
}

/** All that the user has. */
function arrived({ orm }: Orm) {
  return orm.public.Attachment.where({ deletedAt: null }).where((a) => a.place.neq("uploading"));
}

function keyOf({ userId, id }: Pick<AttachmentRow, "userId" | "id">): string {
  // Postgres gives an id back in lower case, however it was sent.
  return `${userId}/${id}`.toLowerCase();
}

/** What is left of a file until the bucket no longer has it. */
function deleted() {
  return { deletedAt: new Date(), name: "", contents: null, bytes: null };
}

/** All files of one user, sent or not. */
export async function deleteFiles({ orm }: Orm, userId: string): Promise<void> {
  await orm.public.Attachment.where({ userId, deletedAt: null }).updateAndCount(deleted());
}

/** Gives the files to the message they are sent with, in the order the user put them. */
export async function takeFiles(tx: Orm, userId: string, messageId: string, ids: string[]) {
  if (ids.length === 0) return null;
  const isDraft = { userId, messageId: null };
  const rows = await arrived(tx)
    .where(isDraft)
    .where((a) => a.id.in(ids))
    .select("id", "name", "kind", "size", "width", "height")
    .all();
  const files = ids.flatMap((id) => rows.filter((row) => row.id === id));
  const taken = await arrived(tx)
    .where(isDraft)
    .where((a) => a.id.in(ids))
    .updateAndCount({ messageId });
  if (files.length !== ids.length || taken !== ids.length) {
    throw new ConflictException("Not all of these files are there any more.");
  }
  return toJson(files as FileInfo[]);
}

function toJson(files: AttachedFile[]) {
  return JSON.parse(JSON.stringify(files));
}
