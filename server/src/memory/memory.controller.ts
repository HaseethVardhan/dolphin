import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  StandardSchemaValidationPipe,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { z } from "zod";

import { DeletionService } from "../account/deletion.service.ts";
import { CurrentUser, type AuthenticatedUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { MemoryJobsService } from "./memory-jobs.service.ts";
import { MemoryService } from "./memory.service.ts";
import { MEMORY_TYPES, REMINDER_ACTIONS } from "./memory.types.ts";

/** The last one of the page before: when it was changed, and its id. */
const cursorSchema = z
  .string()
  .regex(/^[^_]{20,30}_[\w-]{36}$/)
  .transform((cursor) => cursor.split("_") as [string, string])
  .pipe(z.tuple([z.iso.datetime(), z.uuid()]))
  .transform(([updatedAt, id]) => ({ updatedAt: new Date(updatedAt), id }));

const listQuerySchema = z.object({
  type: z.enum(MEMORY_TYPES).optional(),
  before: cursorSchema.optional(),
  /** An app from before there were pages asks without it. */
  limit: z.coerce.number().int().min(1).max(200).default(200),
});

const nameSchema = z.object({
  name: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}]+$/u),
});

const reminderActionSchema = z.object({
  action: z.enum(REMINDER_ACTIONS),
  dueAt: z.string().max(100).optional(),
  repeatRule: z.string().trim().max(200).optional(),
});

@Controller("memory")
@UseGuards(SupabaseAuthGuard)
@UsePipes(StandardSchemaValidationPipe)
export class MemoryController {
  constructor(
    @Inject(MemoryService) private readonly memory: MemoryService,
    @Inject(DeletionService) private readonly deletion: DeletionService,
  ) {}

  @Get()
  async list(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Query({ schema: listQuerySchema }) query: z.infer<typeof listQuerySchema>,
  ) {
    const { memories, total, hasMore } = await this.memory.listMemories(userId, query);
    const last = memories.at(-1);
    return { memories, total, nextBefore: hasMore && last ? `${last.updatedAt}_${last.id}` : null };
  }

  /** What the user says at the welcome. Later they tell Dolphin in the chat. */
  @Put("name")
  async saveName(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Body({ schema: nameSchema }) { name }: z.infer<typeof nameSchema>,
  ) {
    const { warning } = await this.memory.saveName(userId, name);
    if (warning) throw new BadRequestException("This name cannot be saved.");
    return { saved: true };
  }

  @Get("reminders")
  async listReminders(@CurrentUser() { id: userId }: AuthenticatedUser) {
    return { reminders: await this.memory.listReminders(userId) };
  }

  @Post("reminders/:id/action")
  @HttpCode(200)
  async actOnReminder(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Param("id", { schema: z.uuid() }) id: string,
    @Body({ schema: reminderActionSchema }) body: z.infer<typeof reminderActionSchema>,
  ) {
    const updated = await this.memory.updateReminderAction(userId, id, body.action, {
      dueAt: body.dueAt,
      repeatRule: body.repeatRule,
    });
    if (!updated) throw new NotFoundException("Reminder not found.");
    return { reminder: updated };
  }

  /** All that Dolphin has of the user. `DELETE /account` takes their sign-in too. */
  @Delete("account")
  @HttpCode(202)
  async deleteData(@CurrentUser() { id: userId }: AuthenticatedUser) {
    await this.deletion.deleteData(userId);
    return { deleted: true };
  }

  // Last, or it would take the requests for the paths above.
  @Delete(":id")
  @HttpCode(200)
  async remove(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Param("id", { schema: z.uuid() }) id: string,
  ) {
    const result = await this.memory.deleteMemory(userId, id);
    if (result.deletedIds.length === 0) {
      throw new NotFoundException("Memory not found.");
    }
    return { deleted: true, ...result };
  }
}

/**
 * A host that sleeps when nobody is connected cannot tell when a reminder is due, so something outside has
 * to call this every minute. Anyone may: it does only what is due anyway, and says nothing about it.
 */
@Controller("reminders")
export class DueRemindersController {
  constructor(@Inject(MemoryJobsService) private readonly jobs: MemoryJobsService) {}

  @Post("due")
  @HttpCode(204)
  async post(): Promise<void> {
    await this.jobs.catchUpForAnyone();
  }
}
