import { Global, Module } from "@nestjs/common";
import { PrismaService } from "../prisma.service.ts";
import { AuthController } from "./auth.controller.ts";
import { AuthService } from "./auth.service.ts";
import { LockedOut } from "./locked-out.ts";
import { SupabaseAuthGuard } from "./supabase-auth.guard.ts";

/** Everything that a user calls asks who it is. */
@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, LockedOut, SupabaseAuthGuard, PrismaService],
  exports: [AuthService, LockedOut, SupabaseAuthGuard],
})
export class AuthModule {}
