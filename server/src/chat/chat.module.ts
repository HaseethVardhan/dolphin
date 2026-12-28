import { Module } from "@nestjs/common";

import { ApprovalService } from "../approvals/approval.service.ts";
import { ApprovalStore } from "../approvals/approval.store.ts";
import { AuthModule } from "../auth/auth.module.ts";
import { CallGateway } from "../calls/call.gateway.ts";
import { CallService } from "../calls/call.service.ts";
import { CallStore } from "../calls/call.store.ts";
import { DictationGateway } from "../dictation/dictation.gateway.ts";
import { AttachmentController } from "../files/attachment.controller.ts";
import { FilesModule } from "../files/files.module.ts";
import { JobService } from "../jobs/job.service.ts";
import { JobStore } from "../jobs/job.store.ts";
import { ConnectorsModule } from "../connectors/connectors.module.ts";
import { FrontDoor } from "../lines/front-door.ts";
import { MemoryModule } from "../memory/memory.module.ts";
import { NotificationsModule } from "../notifications/notifications.module.ts";
import { PrismaService } from "../prisma.service.ts";
import { UsageModule } from "../usage/usage.module.ts";
import { ChatController } from "./chat.controller.ts";
import { ChatService } from "./chat.service.ts";
import { ChatStore } from "./chat.store.ts";
import { CompactionService } from "./compaction.service.ts";
import { ReportService } from "./report.service.ts";

@Module({
  imports: [AuthModule, UsageModule, MemoryModule, FilesModule, ConnectorsModule, NotificationsModule],
  controllers: [AttachmentController, ChatController],
  providers: [
    ApprovalService,
    ApprovalStore,
    CallGateway,
    CallService,
    CallStore,
    ChatService,
    ChatStore,
    CompactionService,
    DictationGateway,
    FrontDoor,
    JobService,
    JobStore,
    PrismaService,
    ReportService,
  ],
})
export class ChatModule {}
