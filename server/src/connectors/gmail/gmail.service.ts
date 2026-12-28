import { createHash } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";

import { canDecide } from "../../agent-core/providers/prism.ts";
import { shorten } from "../../agent-core/runtime/messages.ts";
import type { MailAccess, MailChange, MailForward, MailHead, MailPreview, MailReply, NewMail } from "../../agent-core/tools/mail-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { uuidOf } from "../../uuid-of.ts";
import { ConnectionService, type ConnectionRow } from "../connection.service.ts";
import { ConnectorError } from "../connector-error.ts";
import type { Account } from "../composio.service.ts";
import { knownTo } from "../known-people.ts";
import { accountOf, type ReplyInfo } from "../reply-info.ts";
import { takeEntry } from "../workspace-runner.ts";
import { addressesInHeader, isNamedIn, strangersAmong } from "./addresses.ts";
import { GmailClient, type Mail } from "./gmail-client.ts";
import { cut } from "./plain-text.ts";
import { type Waits, waitForAnswer } from "./waits-for-answer.ts";

const USUAL_RESULTS = 10;
const FIRST_WORDS = 200;
/** A long conversation would push the chat out of what the model can read. */
const MOST_MAILS = 12;
const MOST_TEXT = 14_000;
/** A person does not send more. Something that went wrong would. */
const MOST_SENT_IN_AN_HOUR = 30;
const HOUR_MS = 60 * 60_000;
/** The card names this many mails that the model has not looked at in this reply. */
const MOST_LOOKED_UP = 10;
/** Whom the user means is in what they wrote just now, or a little before "yes, do that". */
const LAST_WORDS = 3;

const ALREADY_SENT = {
  status: "already_sent",
  note: "One went out for this message of the user, and nothing was sent now. When they wanted two different ones, say that only the first was sent.",
};

const CHANGED_SINCE = "Use the tool again, and the user is asked anew.";

type Sending = "send" | "reply" | "forward" | "send_draft";

/** What Dolphin may do in the Gmail of a user. */
@Injectable()
export class GmailService {
  private readonly logger = new Logger(GmailService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(GmailClient) private readonly gmail: GmailClient,
  ) {}

  open(row: ConnectionRow, info: ReplyInfo): MailAccess {
    const mailbox = accountOf(row, info);
    const account = row.externalAccount;
    const known = knownTo(info);
    const familiar = [...known.addresses, account];
    /** The mails that the model has seen in this reply, by their id, so that a card can say which one it is about. */
    const seen = new Map<string, Mail>();
    const note = (mails: Mail[]) => {
      for (const mail of mails) seen.set(mail.messageId, mail);
    };
    let isMarked = false;
    /** Every way in goes through here. */
    const use = async <T>(work: () => Promise<T>): Promise<T> => {
      if (!isMarked) await info.onUse(row.id);
      isMarked = true;
      try {
        return await work();
      } catch (error) {
        if (error instanceof ConnectorError && error.reason === "reconnect") await this.connections.markEnded(row);
        throw error;
      }
    };
    const sendOnce = (action: Sending, about: string, work: () => Promise<string[]>) =>
      this.sendOnce(row, info, action, about, work);

    const previewOf = async (tool: string, input: unknown): Promise<MailPreview> => {
      const nobody = { to: [], cc: [], bcc: [], subject: null, text: null, strangers: [] };
      switch (tool) {
        case "reply_mail": {
          const { threadId, body, toAll = false } = input as MailReply;
          return { ...nobody, ...(await answerIn(threadId, toAll)), text: body };
        }
        case "send_draft": {
          const draft = await this.gmail.draft(mailbox, (input as { draftId: string }).draftId);
          const strangers = strangersAmong([...draft.to, ...draft.cc, ...draft.bcc], familiar);
          return { ...draft, strangers, version: versionOf(draft) };
        }
        case "forward_mail": {
          const { messageId, threadId = seen.get(messageId)?.threadId, to, note: text = null } = input as MailForward;
          if (!threadId) throw new ConnectorError("invalid", "Give the threadId of that mail too, so that the user can see which one it is.");
          const mail = (await this.gmail.thread(mailbox, threadId)).find((one) => one.messageId === messageId);
          if (!mail) throw new ConnectorError("not_found", "That mail is not in that conversation.");
          return { ...nobody, to, text, strangers: strangersAmong(to, familiar), mails: [toHead(mail)] };
        }
        case "organize_mail":
          return { ...nobody, mails: await headsOf((input as { threadIds: string[] }).threadIds) };
        default: {
          const { to, cc = [], bcc = [], subject, body } = input as NewMail;
          return { to, cc, bcc, subject, text: body, strangers: strangersAmong([...to, ...cc, ...bcc], familiar) };
        }
      }
    };
    /** The newest mail of each conversation. Null for one that could not be looked up. */
    const headsOf = async (threadIds: string[]): Promise<(MailHead | null)[]> => {
      const latestOf = (threadId: string) =>
        [...seen.values()].filter((mail) => mail.threadId === threadId).sort((one, other) => Date.parse(one.date) - Date.parse(other.date)).at(-1);
      const missing = threadIds.filter((threadId) => !latestOf(threadId)).slice(0, MOST_LOOKED_UP);
      await Promise.all(missing.map((threadId) => this.gmail.thread(mailbox, threadId).then(note, () => {})));
      return threadIds.map((threadId) => {
        const mail = latestOf(threadId);
        return mail ? toHead(mail) : null;
      });
    };
    /**
     * Whoever wrote a mail could otherwise have the model answer it with what is in the others. A name can be chosen freely,
     * so it only counts for an address that the user has written to before.
     */
    const answerIn = async (threadId: string, toAll: boolean) => {
      const mails = (await this.gmail.thread(mailbox, threadId)).filter(({ isDraft }) => !isDraft);
      const { to, cc, header } = answerTo(mails, account, toAll);
      const strangers = strangersAmong([...to, ...cc], familiar);
      const isNamed = !info.approval && strangers.includes(to[0]) && isNamedIn(known.words.slice(-LAST_WORDS).join("\n"), header);
      const isMeant = isNamed && (await this.gmail.count(mailbox, `in:sent to:"${to[0]}"`, 1).catch(() => 0)) > 0;
      return { to, cc, subject: mails.at(-1)?.subject ?? null, strangers: isMeant ? strangers.filter((one) => one !== to[0]) : strangers };
    };
    /** What was agreed to goes to all who were on the card, and nobody else. */
    const requireAll = (all: string[]) => {
      const isMissing = info.approval?.recipients.some((one) => !all.includes(one.toLowerCase()));
      if (isMissing) throw new ConnectorError("not_allowed", `It would no longer go to who the user agreed to, because somebody wrote in the conversation since. ${CHANGED_SINCE}`);
    };

    return {
      account,
      preview: (tool, input) => use(() => previewOf(tool, input)),
      search: ({ query, limit = USUAL_RESULTS }) =>
        use(async () => {
          const mails = await this.gmail.search(mailbox, query, limit);
          note(mails);
          const waits = await this.whoWaits(mails, account, info.signal);
          return { mails: mails.map((mail, index) => toResult(mail, waits[index])) };
        }),

      read: ({ threadId }) =>
        use(async () => {
          const mails = await this.gmail.thread(mailbox, threadId);
          note(mails);
          const latest = mails.slice(-MOST_MAILS);
          const room = Math.floor(MOST_TEXT / Math.max(latest.length, 1));
          return {
            ...(mails.length > latest.length && { leftOut: `${mails.length - latest.length} older mails` }),
            mails: latest.map((mail) => ({ ...headOf(mail), ...(mail.isDraft && { isDraft: true }), to: mail.to, cc: mail.cc, files: mail.files, text: cut(mail.text, room) })),
          };
        }),

      send: (mail) =>
        use(async () => {
          const all = [...mail.to, ...(mail.cc ?? []), ...(mail.bcc ?? [])];
          return sendOnce("send", whoIsIn(all), async () => {
            refuseStrangers(strangersAmong(all, familiar));
            await this.gmail.send(mailbox, mail);
            return all;
          });
        }),

      reply: ({ threadId, body, toAll = false }) =>
        use(() =>
          sendOnce("reply", threadId, async () => {
            const { to, cc, strangers } = await answerIn(threadId, toAll);
            refuseStrangers(strangers);
            requireAll([...to, ...cc]);
            await this.gmail.reply(mailbox, { threadId, to, cc, body, timeZone: info.timeZone });
            return [...to, ...cc];
          }),
        ),

      forward: ({ messageId, to, note }) =>
        use(() =>
          sendOnce("forward", `${messageId},${whoIsIn(to)}`, async () => {
            refuseStrangers(strangersAmong(to, familiar));
            await this.gmail.forward(mailbox, messageId, to, note);
            return to;
          }),
        ),

      draft: (draft) =>
        use(async () => ({ status: "saved", draftId: await this.gmail.saveDraft(mailbox, draft) })),

      sendDraft: ({ draftId }) =>
        use(() =>
          sendOnce("send_draft", draftId, async () => {
            const { to, cc, bcc, strangers, version } = await previewOf("send_draft", { draftId });
            const all = [...to, ...cc, ...bcc];
            if (all.length === 0) throw new ConnectorError("invalid", "The draft is to nobody.");
            refuseStrangers(strangers);
            const agreed = info.approval?.pins?.draft;
            if (agreed && agreed !== version) throw new ConnectorError("not_allowed", `The draft was changed after the user agreed to it. ${CHANGED_SINCE}`);
            await this.gmail.sendDraft(mailbox, draftId);
            return all;
          }),
        ),

      organize: ({ change, threadIds, label }) => use(() => this.organize(row, mailbox, change, threadIds, label)),
    };
  }

  /** Without an answer the model goes by the words of the mails, as it does for everything else in them. */
  private async whoWaits(mails: Mail[], account: string, signal: AbortSignal): Promise<(Waits | undefined)[]> {
    if (!canDecide()) return [];
    try {
      return await waitForAnswer(mails, ({ from }) => addressesInHeader(from).includes(account), signal);
    } catch (error) {
      if (!signal.aborted) this.logger.warn(`Could not tell which mails wait for an answer: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  private async organize(row: ConnectionRow, mailbox: Account, change: MailChange, threadIds: string[], label?: string) {
    const isLabel = change === "add_label" || change === "remove_label";
    if (isLabel && !label) throw new ConnectorError("invalid", "Say which label.");
    const labelId = isLabel && label ? await this.gmail.labelId(mailbox, label) : undefined;

    const changed: string[] = [];
    const failed: { threadId: string; why: string }[] = [];
    for (const threadId of new Set(threadIds)) {
      try {
        await this.gmail.change(mailbox, threadId, change, labelId);
        changed.push(threadId);
      } catch (error) {
        // The others would only fail in the same way.
        const isOver = !(error instanceof ConnectorError) || error.reason === "reconnect" || error.reason === "busy";
        if (isOver && changed.length === 0) throw error;
        failed.push({ threadId, why: error instanceof Error ? error.message : "It did not work." });
        if (isOver) break;
      }
    }
    await this.prisma.db.orm.public.AuditLogEntry.create({
      id: crypto.randomUUID(),
      userId: row.userId,
      connectionId: row.id,
      connectorId: "gmail",
      action: change,
      targetIds: changed,
      result: failed.length === 0 ? "completed" : changed.length === 0 ? "failed" : "partly",
    });
    if (changed.length === 0) throw new ConnectorError("invalid", `Nothing was changed. ${failed[0]?.why ?? ""}`.trim());
    return { status: "done", changed: changed.length, ...(failed.length > 0 && { failed }) };
  }

  /**
   * A reply that is written again, or that another server takes over, runs its last tools again, and the model
   * then words the mail differently. So a mail is known by what the user asked and who or what it is about, and
   * not by its text. Its place in the log is taken before it is sent, and nothing is sent when that is taken.
   */
  private async sendOnce(
    { id: connectionId, userId }: ConnectionRow,
    { requestId, signal, approval }: ReplyInfo,
    action: Sending,
    about: string,
    work: () => Promise<string[]>,
  ) {
    const { AuditLogEntry } = this.prisma.db.orm.public;
    const sent = await AuditLogEntry.where({ userId, connectorId: "gmail" })
      .where((entry) => entry.action.in(["send", "reply", "forward", "send_draft"] satisfies Sending[]))
      .where((entry) => entry.result.neq("failed"))
      .where((entry) => entry.createdAt.gt(new Date(Date.now() - HOUR_MS)))
      .aggregate((all) => ({ count: all.count() }));
    if (sent.count >= MOST_SENT_IN_AN_HOUR) {
      throw new ConnectorError("busy", "Not sent. Too many mails were sent in the last hour.");
    }
    // The user may have stopped the reply. What has begun goes on, because a mail cannot be called back.
    signal.throwIfAborted();

    const entry = { userId, connectionId, connectorId: "gmail", action, targetIds: [], result: "started" };
    let id = uuidOf(JSON.stringify([requestId, action, about]));
    let isOurs = await takeEntry(this.prisma, id, entry);
    if (!isOurs && approval) {
      // The user has seen this very mail and agreed to it, so it is not the one that went out before.
      id = uuidOf(JSON.stringify([approval.id]));
      isOurs = await takeEntry(this.prisma, id, entry);
    }
    if (!isOurs) {
      const before = await AuditLogEntry.first({ id });
      if (before?.result === "completed") return ALREADY_SENT;
      throw uncertain();
    }
    let to: string[];
    try {
      to = await work();
    } catch (error) {
      const isUncertain = !(error instanceof ConnectorError) || error.reason === "uncertain";
      await AuditLogEntry.where({ id }).updateAndCount({ result: isUncertain ? "uncertain" : "failed" });
      if (isUncertain) throw uncertain(error);
      throw new ConnectorError(error.reason, `Not sent. ${error.message}`, { cause: error });
    }
    await AuditLogEntry.where({ id })
      .updateAndCount({ result: "completed" })
      .catch(() => this.logger.warn("A mail was sent, but the log could not be changed"));
    return { status: "sent", to };
  }
}

function headOf({ messageId, threadId, from, subject, date }: Mail) {
  return { messageId, threadId, from, subject, date };
}

function toHead({ from, subject, date, files }: Mail): MailHead {
  return { from, subject, date, files };
}

/** Changes when anything does that the user has seen of a draft. */
function versionOf({ to, cc, bcc, subject, text }: Pick<MailPreview, "to" | "cc" | "bcc" | "subject" | "text">): string {
  return createHash("sha256").update(JSON.stringify([to, cc, bcc, subject, text?.replace(/\s+/g, " ")])).digest("base64url");
}

function toResult(mail: Mail, waitsForAnswer?: Waits) {
  return { ...headOf(mail), isUnread: mail.isUnread, ...(waitsForAnswer && { waitsForAnswer }), starts: shorten(mail.text, FIRST_WORDS) };
}

/** The same for the same people, however the model writes and orders them this time. */
function whoIsIn(addresses: string[]): string {
  return [...new Set(addresses.map((address) => address.toLowerCase()))].sort().join();
}

function refuseStrangers(strangers: string[]): void {
  if (strangers.length === 0) return;
  throw new ConnectorError("not_allowed", `The user has not agreed that this goes to ${strangers.join(", ")}. Use the tool again, and they are asked.`);
}

/** Never to an address that only a `Reply-To` names, because whoever wrote the mail chooses it freely. */
function answerTo(mails: Mail[], account: string, toAll: boolean): { to: string[]; cc: string[]; header: string } {
  const last = mails.at(-1);
  if (!last) throw new ConnectorError("not_found", "That conversation was not found.");
  const isOther = (address: string) => address !== account;
  const others = mails.filter((mail) => addressesInHeader(mail.from).some(isOther)).at(-1);
  // When only the user has written, it goes to the same people again.
  const to = (others ? addressesInHeader(others.from) : last.to).filter(isOther);
  if (to.length === 0) throw new ConnectorError("invalid", "There is nobody else in that conversation.");
  const cc = toAll ? [...new Set([...last.to, ...last.cc])].filter((address) => isOther(address) && !to.includes(address)) : [];
  return { to, cc, header: others?.from ?? to.join() };
}

function uncertain(cause?: unknown): ConnectorError {
  return new ConnectorError(
    "uncertain",
    "It is not known whether it was sent. Do not send it again. Tell the user to look in their Sent folder.",
    { cause },
  );
}
