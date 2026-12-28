import { Controller, Delete, HttpCode, Inject, UseGuards } from "@nestjs/common";

import { type AuthenticatedUser, CurrentUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { DeletionService } from "./deletion.service.ts";

@Controller("account")
@UseGuards(SupabaseAuthGuard)
export class AccountController {
  constructor(@Inject(DeletionService) private readonly deletion: DeletionService) {}

  /** Everything, with the sign-in. What only deletes the data is `DELETE /memory/account`. */
  @Delete()
  @HttpCode(202)
  async delete(@CurrentUser() { id: userId }: AuthenticatedUser) {
    await this.deletion.deleteAccount(userId);
    return { deleted: true };
  }
}
