import { Global, Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { ErrorFilter } from "../gate/error.filter.ts";
import { PrismaService } from "../prisma.service.ts";
import { AuthController } from "./auth.controller.ts";
import { AuthService } from "./auth.service.ts";
import { LockedOut } from "./locked-out.ts";
import { SupabaseAuthGuard } from "./supabase-auth.guard.ts";

/** Everything that a user calls asks who it is, and says in the same way what went wrong. */
@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, LockedOut, SupabaseAuthGuard, PrismaService, { provide: APP_FILTER, useClass: ErrorFilter }],
  exports: [AuthService, LockedOut, SupabaseAuthGuard],
})
export class AuthModule {}
