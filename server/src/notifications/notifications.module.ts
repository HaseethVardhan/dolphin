import { Module } from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import { NotificationsController } from "./notifications.controller.ts";
import { NotificationService } from "./notification.service.ts";

@Module({
  controllers: [NotificationsController],
  providers: [NotificationService, PrismaService],
  exports: [NotificationService],
})
export class NotificationsModule {}
