import { Module } from "@nestjs/common";

import { AccountController } from "../account/account.controller.ts";
import { DeletionService } from "../account/deletion.service.ts";
import { ConnectorsModule } from "../connectors/connectors.module.ts";
import { NotificationsModule } from "../notifications/notifications.module.ts";
import { PrismaService } from "../prisma.service.ts";
import { EmbeddingsService } from "./embeddings.service.ts";
import { MemoryJobsService } from "./memory-jobs.service.ts";
import { DueRemindersController, MemoryController } from "./memory.controller.ts";
import { MemoryService } from "./memory.service.ts";
import { MemoryStore } from "./memory.store.ts";
import { PineconeService } from "./pinecone.service.ts";

@Module({
  // It must not import this one: deleting everything also disconnects the apps.
  imports: [ConnectorsModule, NotificationsModule],
  controllers: [AccountController, MemoryController, DueRemindersController],
  providers: [
    PrismaService,
    EmbeddingsService,
    PineconeService,
    MemoryStore,
    MemoryJobsService,
    MemoryService,
    DeletionService,
  ],
  exports: [MemoryService, MemoryStore, MemoryJobsService, PineconeService, EmbeddingsService],
})
export class MemoryModule {}
