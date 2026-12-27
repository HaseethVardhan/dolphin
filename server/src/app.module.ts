import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { AuthModule } from "./auth/auth.module.ts";
import { ChatModule } from "./chat/chat.module.ts";
import { ConnectorsModule } from "./connectors/connectors.module.ts";
import { GateModule } from "./gate/gate.module.ts";
import { MemoryModule } from "./memory/memory.module.ts";
import { PrismaService } from "./prisma.service";
import { PulseService } from "./pulse/pulse.service.ts";

@Module({
  imports: [AuthModule, GateModule, MemoryModule, ConnectorsModule, ChatModule],
  controllers: [AppController],
  providers: [PrismaService, PulseService],
})
export class AppModule {}
