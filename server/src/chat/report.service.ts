import { HttpException, HttpStatus, Inject, Injectable, NotFoundException } from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import { changeForUser } from "../prisma/user-lock.ts";

export const REPORT_REASONS = ["untrue", "harmful", "wrong_action", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const DAY_MS = 24 * 60 * 60_000;
const MOST_REPORTS_A_DAY = 20;

/** What users tell us of answers that were wrong or harmful. Only the reply and the reason are kept, and nothing of what it says. */
@Injectable()
export class ReportService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Who reports a reply again has changed their mind about the reason. */
  report(userId: string, replyId: string, reason: ReportReason): Promise<void> {
    return changeForUser(this.prisma, userId, async ({ orm }) => {
      const { ChatMessage, ReportedReply } = orm.public;
      const reply = await ChatMessage.where({ id: replyId, userId, role: "assistant" }).select("id").first();
      if (!reply) throw new NotFoundException("There is no such reply.");
      if ((await ReportedReply.where({ replyId }).updateAndCount({ reason })) > 0) return;

      const today = await ReportedReply.where({ userId })
        .where((report) => report.createdAt.gt(new Date(Date.now() - DAY_MS)))
        .select("createdAt")
        .orderBy((report) => report.createdAt.asc())
        .limit(MOST_REPORTS_A_DAY)
        .all();
      if (today.length === MOST_REPORTS_A_DAY) throw new TooManyReports(new Date(today[0].createdAt.getTime() + DAY_MS));
      await ReportedReply.create({ replyId, userId, reason });
    });
  }
}

/** In the form of the other limits of a day, so that the app shows the words and does not try again. */
class TooManyReports extends HttpException {
  constructor(until: Date) {
    const message = "You have reported a lot of answers today. Thank you. You can report more tomorrow.";
    const limit = { kind: "reports", most: MOST_REPORTS_A_DAY, used: MOST_REPORTS_A_DAY, resetsAt: until.toISOString() };
    super({ statusCode: HttpStatus.TOO_MANY_REQUESTS, code: "limit_reached", message, limit }, HttpStatus.TOO_MANY_REQUESTS);
  }
}
