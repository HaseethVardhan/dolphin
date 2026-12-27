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
    const profile = await this.authService.getOrCreateProfile(user, timezone);
    const { id, email, timezone: zone, agreedAt, createdAt, updatedAt } = profile;
    return { id, email, timezone: zone, agreedAt, createdAt, updatedAt };
  }

  /** To what the privacy page says about who reads along. The first time counts. */
  @Post("agree")
  @HttpCode(200)
  @UseGuards(SupabaseAuthGuard)
  async agree(@CurrentUser() user: AuthenticatedUser) {
    return { agreedAt: await this.authService.agree(user) };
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
