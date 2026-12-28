import { Inject, Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import { CalendarService } from "./calendar/calendar.service.ts";
import { type ConnectorId, GOOGLE_MAPS_ENABLED } from "./catalog.ts";
import type { ConnectionRow } from "./connection.service.ts";
import { DocsService } from "./docs/docs.service.ts";
import { DriveService } from "./drive/drive.service.ts";
import { GithubService } from "./github/github.service.ts";
import { GmailService } from "./gmail/gmail.service.ts";
import { knownTo, type OpenPlugins } from "./known-people.ts";
import { LinkedinService } from "./linkedin/linkedin.service.ts";
import { MapsService } from "./maps/maps.service.ts";
import type { ReplyInfo } from "./reply-info.ts";
import { SheetsService } from "./sheets/sheets.service.ts";

/** The apps that a user has connected, and that let us in. */
export type Connected = Partial<Record<ConnectorId, ConnectionRow>>;

/** Opens the user's other apps for a reply. What may be done in each is up to its own service. */
@Injectable()
export class PluginService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(GmailService) private readonly gmail: GmailService,
    @Inject(CalendarService) private readonly calendar: CalendarService,
    @Inject(DriveService) private readonly drive: DriveService,
    @Inject(DocsService) private readonly docs: DocsService,
    @Inject(SheetsService) private readonly sheets: SheetsService,
    @Inject(MapsService) private readonly maps: MapsService,
    @Inject(GithubService) private readonly github: GithubService,
    @Inject(LinkedinService) private readonly linkedin: LinkedinService,
  ) {}

  async connectedTo(userId: string): Promise<Connected> {
    const rows = await this.prisma.db.orm.public.ConnectorConnection.where({ userId, status: "active" }).all();
    return Object.fromEntries(rows.map((row) => [row.connectorId, row]));
  }

  open(connected: Connected, reply: ReplyInfo): OpenPlugins {
    const info = { ...reply, reply: { lookUps: 0 } };
    const known = knownTo(info);
    const accounts = Object.values(connected).flatMap(({ externalAccount }) => (externalAccount.includes("@") ? [externalAccount] : []));
    const { gmail, google_calendar, google_drive, google_docs, google_sheets, google_maps, github, linkedin } = connected;
    return {
      // The user is no stranger to themselves.
      known: { ...known, addresses: [...known.addresses, ...accounts] },
      mail: gmail && this.gmail.open(gmail, info),
      calendar: google_calendar && this.calendar.open(google_calendar, info),
      drive: google_drive && this.drive.open(google_drive, info),
      docs: google_docs && this.docs.open(google_docs, info),
      sheets: google_sheets && this.sheets.open(google_sheets, info),
      maps: GOOGLE_MAPS_ENABLED && google_maps ? this.maps.open(google_maps, info) : undefined,
      github: github && this.github.open(github, info),
      linkedin: linkedin && this.linkedin.open(linkedin, info),
    };
  }
}
