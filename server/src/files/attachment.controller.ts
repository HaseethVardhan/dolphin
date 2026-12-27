import type { IncomingMessage, ServerResponse } from "node:http";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Put,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  StandardSchemaValidationPipe,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { z } from "zod";

import { type AuthenticatedUser, CurrentUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { toStorable } from "../chat/chat-message.ts";
import type { FileInfo } from "./attached-file.ts";
import { AttachmentService } from "./attachment.service.ts";
import { SILENT_MS } from "./bucket.ts";
import { imageTypeOf } from "./file-kind.ts";

const LONGEST_NAME = 200;
/** For who has waited too long for room in memory. */
const AGAIN_AFTER_S = 5;

const sideSchema = z.coerce.number().int().min(1).max(20_000).optional();
const fileSchema = z.object({
  name: z.string().overwrite(toStorable).trim().min(1).transform((name) => toStorable(name.slice(0, LONGEST_NAME))),
  width: sideSchema,
  height: sideSchema,
});
const beforeSchema = z.object({ before: z.iso.datetime({ offset: true }).transform((time) => new Date(time)) });

const fileId = () => Param("id", { schema: z.uuid() });

/**
 * The files that go with messages. The app sends each one by itself as soon as it is picked, with an id that it
 * makes up, and then names those ids in the message. So sending one again does nothing twice.
 */
@Controller("chat/attachments")
@UseGuards(SupabaseAuthGuard)
@UsePipes(StandardSchemaValidationPipe)
export class AttachmentController {
  constructor(@Inject(AttachmentService) private readonly attachments: AttachmentService) {}

  /** The body is the file and nothing else, as `application/octet-stream`. None of it is read before it may come. */
  @Put(":id")
  async add(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @fileId() id: string,
    @Query({ schema: fileSchema }) { name, width, height }: z.infer<typeof fileSchema>,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const size = Number(request.headers["content-length"] ?? Number.NaN);
    if (!Number.isSafeInteger(size)) throw new BadRequestException("Say how large the file is.");
    if (size === 0) throw new BadRequestException("The file is empty.");
    const known = await this.attachments.mayAdd(userId, id, size);
    if (known) return { attachment: known };

    const leave = await inTurn(this.attachments.enterToAdd(userId, size), response);
    try {
      const bytes = await readBody(request, size);
      return { attachment: await this.attachments.add(userId, { id, name, width: width ?? null, height: height ?? null }, bytes) };
    } finally {
      leave();
    }
  }

  @Get(":id")
  async read(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @fileId() id: string,
    @Req() request: IncomingMessage,
    @Res() response: ServerResponse,
  ): Promise<void> {
    const file = await this.attachments.info(userId, id);
    if (!file) throw new NotFoundException("There is no such file.");
    const tag = `"${file.id}"`;
    // What is in a file never changes, and nobody can guess its id, so a browser need not ask again with each new token.
    // For a week and not longer: its copy stays on the device after the user has deleted everything.
    const headers = { etag: tag, "cache-control": "private, max-age=604800, immutable" };
    if (request.headers["if-none-match"]?.includes(tag)) {
      response.writeHead(304, headers).end();
      return;
    }

    const opened = await inTurn(this.attachments.open(userId, id), response);
    if (!opened) throw new NotFoundException("There is no such file.");
    try {
      await passOn(file, opened.body, response, headers);
    } finally {
      opened.leave();
    }
  }

  /** Makes room: deletes the files that were sent before a time. What was in them stays in the messages, in words. */
  @Delete()
  removeSent(@CurrentUser() { id: userId }: AuthenticatedUser, @Query({ schema: beforeSchema }) { before }: z.infer<typeof beforeSchema>) {
    return this.attachments.removeSent(userId, before);
  }

  /** Does nothing to a file that was sent. */
  @Delete(":id")
  @HttpCode(204)
  async remove(@CurrentUser() { id: userId }: AuthenticatedUser, @fileId() id: string): Promise<void> {
    await this.attachments.remove(userId, id);
  }
}

/** Tells the app when to come back, if there was no room for too long. */
async function inTurn<T>(entering: Promise<T>, response: ServerResponse): Promise<T> {
  try {
    return await entering;
  } catch (error) {
    if (error instanceof ServiceUnavailableException) response.setHeader("Retry-After", AGAIN_AFTER_S);
    throw error;
  }
}

/** Into one piece of memory, or it would take twice the room at the end. */
async function readBody(request: IncomingMessage, size: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(size);
  let length = 0;
  // Whoever has stopped sending must not keep the room of others.
  request.setTimeout(SILENT_MS, () => request.destroy());
  try {
    for await (const chunk of request as AsyncIterable<Buffer>) {
      if (length + chunk.length > size) throw new PayloadTooLargeException();
      length += chunk.copy(bytes, length);
    }
  } catch (error) {
    // The user has taken it away again, or their connection is gone. Nobody hears this, and it is no error of ours.
    if (request.destroyed && !(error instanceof PayloadTooLargeException)) throw new BadRequestException("Not all of the file has arrived.");
    throw error;
  }
  request.setTimeout(0);
  // Something before us has read it, as a request in JSON.
  if (length < size) throw new BadRequestException("Not all of the file has arrived.");
  return bytes;
}

/** Sends a file as it comes, so that a slow reader keeps only a piece of it in memory, and one that stops is given up. */
async function passOn(file: FileInfo, body: Readable, response: ServerResponse, headers: Record<string, string>): Promise<void> {
  response.setTimeout(SILENT_MS, () => response.destroy());
  const pieces = body[Symbol.asyncIterator]() as AsyncIterableIterator<Buffer>;
  const first = await pieces.next();
  const start = first.done ? Buffer.alloc(0) : first.value;
  response.writeHead(200, {
    ...headers,
    // A browser never gets to open anything but a picture on our address.
    "content-type": imageTypeOf(start) ?? "application/octet-stream",
    "content-length": file.size,
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    "x-content-type-options": "nosniff",
  });
  try {
    await pipeline(async function* () {
      yield start;
      yield* pieces;
    }, response);
  } catch {
    // The reader is gone, or the bucket is. The length says that something is missing.
    response.destroy();
  }
}
