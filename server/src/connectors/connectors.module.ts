import { Module } from "@nestjs/common";

import { FilesModule } from "../files/files.module.ts";
import { MemoryModule } from "../memory/memory.module.ts";
import { NotificationsModule } from "../notifications/notifications.module.ts";
import { PrismaService } from "../prisma.service.ts";
import { CalendarClient } from "./calendar/calendar-client.ts";
import { CalendarService } from "./calendar/calendar.service.ts";
import { ComposioService } from "./composio.service.ts";
import { ConnectionService } from "./connection.service.ts";
import { ConnectorsController } from "./connectors.controller.ts";
import { DocsClient } from "./docs/docs-client.ts";
import { DocsService } from "./docs/docs.service.ts";
import { DriveClient } from "./drive/drive-client.ts";
import { DriveService } from "./drive/drive.service.ts";
import { GithubClient } from "./github/github-client.ts";
import { GithubService } from "./github/github.service.ts";
import { GmailClient } from "./gmail/gmail-client.ts";
import { GmailService } from "./gmail/gmail.service.ts";
import { NewMailService } from "./gmail/new-mail.service.ts";
import { LinkedinClient } from "./linkedin/linkedin-client.ts";
import { LinkedinService } from "./linkedin/linkedin.service.ts";
import { MapsClient } from "./maps/maps-client.ts";
import { MapsService } from "./maps/maps.service.ts";
import { PluginService } from "./plugin.service.ts";
import { SheetsClient } from "./sheets/sheets-client.ts";
import { SheetsService } from "./sheets/sheets.service.ts";

@Module({
  imports: [FilesModule, MemoryModule, NotificationsModule],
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
    DriveClient,
    DriveService,
    DocsClient,
    DocsService,
    SheetsClient,
    SheetsService,
    MapsClient,
    MapsService,
    GithubClient,
    GithubService,
    LinkedinClient,
    LinkedinService,
    PluginService,
  ],
  exports: [ConnectionService, PluginService],
})
export class ConnectorsModule {}
