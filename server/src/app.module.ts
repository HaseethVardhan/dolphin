import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { AuthModule } from "./auth/auth.module.ts";
import { ChatModule } from "./chat/chat.module.ts";
import { MemoryModule } from "./memory/memory.module.ts";
import { PrismaService } from "./prisma.service";

@Module({
  imports: [AuthModule, MemoryModule, ChatModule],
  controllers: [AppController],
  providers: [PrismaService],
})
export class AppModule {}
