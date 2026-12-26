import { Module } from "@nestjs/common";
import { MemoryModule } from "../memory/memory.module.ts";
import { PrismaService } from "../prisma.service.ts";
import { ChatController } from "./chat.controller.ts";
import { ChatService } from "./chat.service.ts";
import { ChatStore } from "./chat.store.ts";

@Module({
  imports: [MemoryModule],
  controllers: [ChatController],
  providers: [ChatService, ChatStore, PrismaService],
})
export class ChatModule {}
