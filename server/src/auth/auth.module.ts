import { Module } from "@nestjs/common";
import { PrismaService } from "../prisma.service.ts";
import { AuthController } from "./auth.controller.ts";
import { AuthService } from "./auth.service.ts";
import { SupabaseAuthGuard } from "./supabase-auth.guard.ts";

@Module({
  controllers: [AuthController],
  providers: [AuthService, SupabaseAuthGuard, PrismaService],
  exports: [SupabaseAuthGuard, AuthService],
})
export class AuthModule {}
