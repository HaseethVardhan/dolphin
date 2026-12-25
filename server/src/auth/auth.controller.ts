import { Controller, Get, UseGuards } from "@nestjs/common";
import { AuthService } from "./auth.service.ts";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "./decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "./supabase-auth.guard.ts";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get("me")
  @UseGuards(SupabaseAuthGuard)
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getOrCreateProfile(user);
  }
}
