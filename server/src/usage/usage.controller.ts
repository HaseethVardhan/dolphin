import { Controller, Get, Inject, UseGuards } from "@nestjs/common";

import { type AuthenticatedUser, CurrentUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { UsageService } from "./usage.service.ts";

@Controller("usage")
@UseGuards(SupabaseAuthGuard)
export class UsageController {
  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  @Get()
  view(@CurrentUser() { id: userId }: AuthenticatedUser) {
    return this.usage.view(userId);
  }
}
