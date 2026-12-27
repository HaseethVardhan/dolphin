import { Inject, Injectable, NotFoundException } from "@nestjs/common";

import type { ToolOutput } from "../agent-core/index.ts";
import type { MessageRow } from "../chat/chat-message.ts";
import { closeWaiting, latestMessage } from "../chat/chat.store.ts";
import { leaseEnd, type RunKey, toStored } from "../chat/run-lease.ts";
import { allowAlways } from "../connectors/connection.service.ts";
import { PrismaService } from "../prisma.service.ts";
import { changeForUser } from "../prisma/user-lock.ts";
import { type Approval, approvalsOf, type Decision, decided, isPending } from "./approval.ts";

/**
 * What the user was asked and what they said, on the reply that asked. Everything here waits for the lock of the
 * user, so two taps, two devices or two servers never decide or carry out the same thing twice.
 */
@Injectable()
export class ApprovalStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * Notes what the user decided. Once nothing is left to decide, the reply goes on as `runId`, at the end of the
   * chat: only the latest message can be an open reply, and a reminder may have come after it. The first decision
   * counts, so one that comes late gives the reply as it is.
   */
  decide(userId: string, replyId: string, id: string, decision: Decision, runId: string): Promise<MessageRow> {
    return changeForUser(this.prisma, userId, async (tx) => {
      const { ChatMessage } = tx.orm.public;
      const reply = await ChatMessage.first({ id: replyId, userId });
      const before = reply ? approvalsOf(reply) : [];
      const asked = before.find((approval) => approval.id === id);
      if (!reply || !asked) throw new NotFoundException("There is no such question.");
      if (reply.status !== "waiting") return reply;
      if (!isPending(asked)) return before.some(isPending) ? reply : await closeWaiting(tx, reply);

      if (decision === "always") {
        const connection = { id: asked.connectionId, userId, connectorId: asked.app };
        await allowAlways(tx, connection, asked.action, true);
      }
      const approvals = toStored(decided(before, id, decision));
      if (approvalsOf({ approvals }).some(isPending)) {
        return (await ChatMessage.where({ id: replyId }).updateFirst({ approvals })) ?? reply;
      }
      const goesOn = { approvals, status: "working" as const, failure: null, recoveries: 0, runId, leaseExpiresAt: leaseEnd() };
      const latest = await latestMessage(tx, userId);
      if (latest?.id === replyId) return (await ChatMessage.where({ id: replyId }).updateFirst(goesOn)) ?? reply;
      const { position: _before, ...rest } = reply;
      await ChatMessage.where({ id: replyId }).deleteAndCount();
      return ChatMessage.create({ ...rest, ...goesOn });
    });
  }

  /** Notes that it is about to be done. False when the run lost the reply, and then it must not be. */
  start(userId: string, { id: replyId, runId }: RunKey, id: string): Promise<boolean> {
    return this.change(userId, { id: replyId, runId, status: "working" }, id, (approval) =>
      approval.startedAt === null ? { ...approval, startedAt: new Date().toISOString() } : null,
    );
  }

  /** Notes how it went, also when the reply was paused or given to another run meanwhile. */
  finish(userId: string, replyId: string, id: string, output: ToolOutput): Promise<boolean> {
    return this.change(userId, { id: replyId }, id, (approval) => (approval.output === null ? { ...approval, output } : null));
  }

  async outputOf(userId: string, replyId: string, id: string): Promise<ToolOutput | null> {
    const reply = await this.prisma.db.orm.public.ChatMessage.first({ id: replyId, userId });
    return (reply && approvalsOf(reply).find((approval) => approval.id === id)?.output) ?? null;
  }

  private change(
    userId: string,
    reply: { id: string; runId?: string; status?: "working" },
    id: string,
    apply: (approval: Approval) => Approval | null,
  ): Promise<boolean> {
    return changeForUser(this.prisma, userId, async ({ orm }) => {
      const row = await orm.public.ChatMessage.first({ ...reply, userId });
      const before = row ? approvalsOf(row) : [];
      const asked = before.find((approval) => approval.id === id);
      const next = asked && apply(asked);
      if (!next) return false;
      const approvals = toStored(before.map((approval) => (approval === asked ? next : approval)));
      return (await orm.public.ChatMessage.where({ id: reply.id }).updateAndCount({ approvals })) > 0;
    });
  }
}
