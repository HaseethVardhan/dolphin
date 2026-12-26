import { Module } from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import { CalendarClient } from "./calendar/calendar-client.ts";
import { CalendarService } from "./calendar/calendar.service.ts";
import { ComposioService } from "./composio.service.ts";
import { ConnectionService } from "./connection.service.ts";
import { ConnectorsController } from "./connectors.controller.ts";
import { GmailClient } from "./gmail/gmail-client.ts";
import { GmailService } from "./gmail/gmail.service.ts";
import { NewMailService } from "./gmail/new-mail.service.ts";

@Module({
  controllers: [ConnectorsController],
  providers: [
    PrismaService,
    ComposioService,
    ConnectionService,
    GmailClient,
    GmailService,
    NewMailService,
    CalendarClient,
    CalendarService,
  ],
  exports: [GmailService, CalendarService],
})
export class ConnectorsModule {}
