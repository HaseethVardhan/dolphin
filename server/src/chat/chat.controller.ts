import type { ServerResponse } from "node:http";

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  StandardSchemaValidationPipe,
  UseFilters,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { z } from "zod";

import { CurrentUser, type AuthenticatedUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { toStorable } from "./chat-message.ts";
import { ChatService } from "./chat.service.ts";
import { REPORT_REASONS, ReportService } from "./report.service.ts";
import { TooFastFilter } from "./too-fast.ts";

const KEEP_ALIVE_MS = 15_000;
/** The app counts the same way, and tells the user before it sends. */
const MAX_MESSAGE_LENGTH = 20_000;
const MAX_ATTACHMENTS = 10;

/** Postgres gives an id back in lower case, however it was sent. */
const idSchema = z.uuid().toLowerCase();
const pageSchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const messageSchema = z
  .object({
    id: idSchema,
    replyId: idSchema,
    text: z.string().overwrite(toStorable).trim().max(MAX_MESSAGE_LENGTH),
    attachmentIds: z
      .array(idSchema)
      .max(MAX_ATTACHMENTS)
      .refine((ids) => new Set(ids).size === ids.length)
      .default([]),
  })
  .refine(({ id, replyId }) => id !== replyId)
  .refine(({ text, attachmentIds }) => text !== "" || attachmentIds.length > 0);
const replacementSchema = z.object({ id: idSchema });
const decisionSchema = z.object({ decision: z.enum(["approve", "always", "decline"]) });
const reportSchema = z.object({ reason: z.enum(REPORT_REASONS) });

const replyId = () => Param("id", { schema: idSchema });

/**
 * The user's one chat. The app picks the ids of new messages, so it can send any of these requests
 * again after a lost connection without doing anything twice.
 */
@Controller("chat")
@UseGuards(SupabaseAuthGuard)
@UsePipes(StandardSchemaValidationPipe)
@UseFilters(TooFastFilter)
export class ChatController {
  constructor(
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(ReportService) private readonly reports: ReportService,
  ) {}

  @Get("messages")
  list(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Query({ schema: pageSchema }) query: z.infer<typeof pageSchema>,
  ) {
    return this.chat.page(userId, query);
  }

  @Post("messages")
  @HttpCode(200)
  async send(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Body({ schema: messageSchema }) message: z.infer<typeof messageSchema>,
  ) {
    return { messages: await this.chat.send(userId, message) };
  }

  @Get("replies/:id")
  async read(@CurrentUser() { id: userId }: AuthenticatedUser, @replyId() id: string) {
    const reply = await this.chat.find(userId, id);
    if (!reply) throw new NotFoundException("There is no such reply.");
    return { reply };
  }

  @Post("replies/:id/pause")
  @HttpCode(200)
  async pause(@CurrentUser() { id: userId }: AuthenticatedUser, @replyId() id: string) {
    return { reply: await this.chat.pause(userId, id) };
  }

  @Post("replies/:id/resume")
  @HttpCode(200)
  async resume(@CurrentUser() { id: userId }: AuthenticatedUser, @replyId() id: string) {
    return { reply: await this.chat.resume(userId, id) };
  }

  @Post("replies/:id/replace")
  @HttpCode(200)
  async replace(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @replyId() id: string,
    @Body({ schema: replacementSchema }) body: z.infer<typeof replacementSchema>,
  ) {
    return { reply: await this.chat.replace(userId, id, body.id) };
  }

  /** Only the first decision counts, so it can be sent again. Gives the reply, which may go on by then. */
  @Post("replies/:id/approvals/:approvalId")
  @HttpCode(200)
  async decide(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @replyId() id: string,
    @Param("approvalId", { schema: idSchema }) approvalId: string,
    @Body({ schema: decisionSchema }) { decision }: z.infer<typeof decisionSchema>,
  ) {
    return { reply: await this.chat.decide(userId, id, approvalId, decision) };
  }

  /** The user says that an answer was wrong or harmful. */
  @Post("replies/:id/report")
  @HttpCode(200)
  async report(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @replyId() id: string,
    @Body({ schema: reportSchema }) { reason }: z.infer<typeof reportSchema>,
  ) {
    await this.reports.report(userId, id, reason);
    return { reported: true };
  }

  @Get("work")
  work(@CurrentUser() { id: userId }: AuthenticatedUser) {
    return this.chat.work(userId);
  }

  @Post("work/stop")
  @HttpCode(200)
  stopWork(@CurrentUser() { id: userId }: AuthenticatedUser) {
    return this.chat.stopWork(userId);
  }

  /** One JSON event a line. Blank lines keep the connection open while the model thinks. */
  @Get("replies/:id/events")
  async follow(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @replyId() id: string,
    @Res() response: ServerResponse,
  ): Promise<void> {
    const connection = new AbortController();
    response.on("close", () => connection.abort());
    response.writeHead(200, {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    });
    response.flushHeaders();
    const keepAlive = setInterval(() => response.write("\n"), KEEP_ALIVE_MS);

    try {
      for await (const event of this.chat.follow(userId, id, connection.signal)) {
        response.write(`${JSON.stringify(event)}\n`);
      }
    } catch (error) {
      if (!connection.signal.aborted) throw error;
    } finally {
      clearInterval(keepAlive);
      response.end();
    }
  }
}
