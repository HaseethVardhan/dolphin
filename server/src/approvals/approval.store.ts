import { randomUUID } from "node:crypto";

import { Inject, Injectable, NotFoundException } from "@nestjs/common";

import type { ToolCall, ToolOutput } from "../agent-core/index.ts";
import { type MessageRow, progressOf } from "../chat/chat-message.ts";
import { closeQuestions, closeWaiting, latestMessage, moveToEnd, stopReply } from "../chat/chat.store.ts";
import { leaseEnd, type RunKey, toStored } from "../chat/run-lease.ts";
import { allowAlways } from "../connectors/connection.service.ts";
import { PrismaService } from "../prisma.service.ts";
import { changeForUser } from "../prisma/user-lock.ts";
import { type Approval, approvalsOf, type Decision, decided, isForAccount, isOfCall, isPending, superseded } from "./approval.ts";

/** Nobody gets as many messages in an hour, and that is the longest a call can be. */
const MOST_SINCE_A_CALL = 300;

/** Something that a voice call wants to do, and what the user is asked about it, or has agreed to for good. */
export interface Wanted {
  call: ToolCall;
  approval: Approval;
}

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
        const connection = await tx.orm.public.ConnectorConnection.first({ id: asked.connectionId, userId });
        // They said it of the account that they saw, and another one may have taken its place.
        if (connection && isForAccount(asked, connection)) await allowAlways(tx, { userId, connectorId: asked.app }, asked.action, true);
      }
      const approvals = toStored(decided(before, id, decision));
      if (approvalsOf({ approvals }).some(isPending)) {
        return (await ChatMessage.where({ id: replyId }).updateFirst({ approvals })) ?? reply;
      }
      // There is one question at most. A second one could be about the same thing, and then it would be done twice.
      await closeQuestions(tx, userId, replyId);
      const latest = await latestMessage(tx, userId);
      // What is being written goes on. It can only be what a call was allowed to do for good, and that is soon done.
      if (latest?.status === "paused") await stopReply(tx, latest);
      if (latest?.id !== replyId) await moveToEnd(tx, replyId);
      const goesOn = { approvals, status: "working" as const, failure: null, recoveries: 0, runId, leaseExpiresAt: leaseEnd() };
      return (await ChatMessage.where({ id: replyId }).updateFirst(goesOn)) ?? reply;
    });
  }

  /**
   * Puts what a voice call wants to do into the chat, as a reply that holds nothing else. What the user has to agree to
   * waits there, together with what this or an earlier call has asked before, because there is one waiting reply at most.
   * What they allow for good is a reply of its own that goes on as `runId`, and is given back. `closed` is what the chat
   * itself had asked, and what is over now, as when the user writes something else. Null while a reply is being written,
   * because only the latest message can be an open one. `mayAdd` is asked while nobody else can change the chat.
   */
  putForward(userId: string, wanted: Wanted[], runId: string, mayAdd: () => boolean): Promise<{ agreed: MessageRow | null; closed: Approval[] } | null> {
    return changeForUser(this.prisma, userId, async (tx) => {
      const { ChatMessage } = tx.orm.public;
      if (!mayAdd()) throw new Error("The user does not want it any more, so nothing was done.");
      const latest = await latestMessage(tx, userId);
      if (latest?.status === "working") return null;
      if (latest?.status === "paused") await stopReply(tx, latest);

      const asked = wanted.filter(({ approval }) => isPending(approval));
      const closed: Approval[] = [];
      if (asked.length > 0) {
        let before: MessageRow | null = null;
        for (const reply of await ChatMessage.where({ userId, status: "waiting" }).all()) {
          const approvals = approvalsOf(reply);
          if (isOfCall(approvals) && approvals.some(isPending)) {
            before = reply;
            continue;
          }
          closed.push(...approvals.filter(isPending));
          await closeWaiting(tx, reply);
        }
        const held = superseded(before ? approvalsOf(before) : [], asked.map(({ approval }) => approval));
        const values = { ...toMessage(asked, before), approvals: toStored([...held, ...asked.map(({ approval }) => approval)]) };
        if (before) await ChatMessage.where({ id: before.id }).updateAndCount(values);
        else await ChatMessage.create({ id: randomUUID(), userId, role: "assistant", status: "waiting", ...values });
      }

      const agreed = wanted.filter(({ approval }) => !isPending(approval));
      if (agreed.length === 0) return { agreed: null, closed };
      return {
        closed,
        agreed: await ChatMessage.create({
          id: randomUUID(),
          userId,
          role: "assistant",
          status: "working",
          ...toMessage(agreed, null),
          approvals: toStored(agreed.map(({ approval }) => approval)),
          runId,
          leaseExpiresAt: leaseEnd(),
        }),
      };
    });
  }

  /**
   * The replies that hold what a voice call has asked for, oldest first. `since` is when it began. One of them can be from
   * an earlier call, whose question was still open. They are all near the end of the chat. This is asked for again and
   * again during a call, and must not go through years of messages.
   */
  async ofCall(userId: string, callId: string, since: Date): Promise<Pick<MessageRow, "id" | "status" | "approvals" | "updatedAt">[]> {
    const newest = await this.prisma.db.orm.public.ChatMessage.where({ userId })
      .select("id", "status", "approvals", "updatedAt")
      .orderBy((m) => m.position.desc())
      .limit(MOST_SINCE_A_CALL)
      .all();
    return newest.filter((reply) => reply.updatedAt >= since && isOfCall(approvalsOf(reply), callId)).reverse();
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

/** All calls stand in one message, because the user is asked about those of the last step. It has content of the apps in it. */
function toMessage(wanted: Wanted[], before: MessageRow | null) {
  const [step] = before ? progressOf(before).steps : [];
  const earlier = step?.role === "assistant" && typeof step.content !== "string" ? step.content : [];
  const calls = wanted.map(({ call }) => ({ type: "tool-call" as const, toolCallId: call.callId, toolName: call.tool, input: call.input }));
  return {
    steps: toStored([{ role: "assistant", content: [...earlier, ...calls] }]),
    sourceConnectionId: wanted[0]?.approval.connectionId ?? null,
  };
}
