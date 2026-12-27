import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Put,
  StandardSchemaValidationPipe,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { z } from "zod";

import { type AuthenticatedUser, CurrentUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { type Device, deviceSchema } from "./device.ts";
import { MUTABLE } from "./notification.ts";
import { NotificationService } from "./notification.service.ts";

const changeSchema = z.union([z.object({ kind: z.enum(MUTABLE), isOn: z.boolean() }), z.object({ hidesWords: z.boolean() })]);
const tokenSchema = z.object({ token: z.string().min(1).max(1_000) });
const hereSchema = z.object({
  id: z.uuid(),
  isHere: z.boolean(),
  idleMs: z.number().int().min(0).max(24 * 3_600_000),
});

const TEST_AGAIN_MS = 5_000;

@Controller("notifications")
@UseGuards(SupabaseAuthGuard)
@UsePipes(StandardSchemaValidationPipe)
export class NotificationsController {
  private readonly testedAt = new Map<string, number>();

  constructor(@Inject(NotificationService) private readonly notifications: NotificationService) {}

  @Get()
  settings(@CurrentUser() { id: userId }: AuthenticatedUser) {
    return this.notifications.settings(userId);
  }

  @Patch()
  async change(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Body({ schema: changeSchema }) change: z.infer<typeof changeSchema>,
  ) {
    if ("kind" in change) await this.notifications.change(userId, change.kind, change.isOn);
    else await this.notifications.hideWords(userId, change.hidesWords);
    return this.notifications.settings(userId);
  }

  @Put("devices")
  async addDevice(@CurrentUser() { id: userId }: AuthenticatedUser, @Body({ schema: deviceSchema }) device: Device) {
    await this.notifications.addDevice(userId, device);
    return { saved: true };
  }

  @Delete("devices")
  async removeDevice(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Body({ schema: tokenSchema }) { token }: z.infer<typeof tokenSchema>,
  ) {
    await this.notifications.removeDevice(userId, token);
    return { deleted: true };
  }

  @Post("test")
  @HttpCode(200)
  async test(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Body({ schema: tokenSchema }) { token }: z.infer<typeof tokenSchema>,
  ) {
    const now = Date.now();
    for (const [id, at] of this.testedAt) if (now - at > TEST_AGAIN_MS) this.testedAt.delete(id);
    if (this.testedAt.has(userId)) {
      throw new HttpException("Wait a few seconds before you send another one.", HttpStatus.TOO_MANY_REQUESTS);
    }
    this.testedAt.set(userId, now);
    return { sent: await this.notifications.test(userId, token) };
  }

  @Post("here")
  @HttpCode(200)
  async setHere(
    @CurrentUser() { id: userId }: AuthenticatedUser,
    @Body({ schema: hereSchema }) presence: z.infer<typeof hereSchema>,
  ) {
    await this.notifications.setHere(userId, presence);
    return { saved: true };
  }
}
