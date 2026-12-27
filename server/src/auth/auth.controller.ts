import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  StandardSchemaValidationPipe,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { z } from "zod";
import { AuthService } from "./auth.service.ts";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "./decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "./supabase-auth.guard.ts";

const timezoneSchema = z.object({
  timezone: z.string().trim().min(1).max(64),
});

@Controller("auth")
@UsePipes(StandardSchemaValidationPipe)
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Get("me")
  @UseGuards(SupabaseAuthGuard)
  async getMe(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("x-timezone") timezone?: string,
  ) {
    return this.authService.getOrCreateProfile(user, timezone);
  }

  @Post("timezone")
  @HttpCode(200)
  @UseGuards(SupabaseAuthGuard)
  async setTimezone(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: timezoneSchema }) body: z.infer<typeof timezoneSchema>,
  ) {
    return this.authService.updateTimezone(user.id, body.timezone);
  }
}
