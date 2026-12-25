import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { AuthModule } from "./auth/auth.module.ts";
import { ChatModule } from "./chat/chat.module.ts";
import { PrismaService } from "./prisma.service";

@Module({
  imports: [AuthModule, ChatModule],
  controllers: [AppController],
  providers: [PrismaService],
})
export class AppModule {}
