import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable, Logger } from "@nestjs/common";
import { waitUntil } from "@prisma/compute";

import {
  carryOut,
  NOBODY_KNOWS,
  type OpenCall,
  openCalls,
  type ReplyProgress,
  subjectOf,
  type ToolCall,
  type ToolOutput,
  withOutputs,
} from "../agent-core/index.ts";
import { type RunKey, saveEnd } from "../chat/run-lease.ts";
import { ConnectionService } from "../connectors/connection.service.ts";
import { ConnectorError } from "../connectors/connector-error.ts";
import type { OpenPlugins } from "../connectors/known-people.ts";
import { targetIdOf } from "../connectors/workspace-helpers.ts";
import { NotificationService } from "../notifications/notification.service.ts";
import {
  answered,
  type Approval,
  approvalFor,
  askedBefore,
  CARRY_OUT_MS,
  isForAccount,
  isPending,
  keyOf,
  purposeOf,
} from "./approval.ts";
import { ApprovalStore, type Wanted } from "./approval.store.ts";
import { cardOf, targetOf } from "./cards.ts";
import { asInput, guestsIn } from "./cards/values.ts";
import { isException } from "./exceptions.ts";
import { loadedBy } from "./loads.ts";
import { type Action, actionOf } from "./policy.ts";

const LOOK_AGAIN_MS = 1_000;

/** A reply that is being written, as far as it matters here. */
export interface AskingRun extends RunKey {
  readonly userId: string;
  readonly controller: AbortController;
  progress: ReplyProgress;
  approvals: Approval[];
}

/** What was agreed to and done so far decides what has to be asked. */
type Asking = Pick<AskingRun, "userId" | "approvals"> & {
  /** Null on a call, where nobody hands it on. */
  progress: ReplyProgress | null;
};

/**
 * Stands between Dolphin and the apps of the user. Reading is free. Whatever changes something is asked about
 * first, unless the user allows that kind of thing for good, and then exactly what they agreed to is done, once.
 *
 * A reply that asks ends as `waiting`, and keeps the call that it wanted to make. The decision starts another run
 * of the same reply, on any server and at any time, which does it and goes on from there.
 */
@Injectable()
export class ApprovalService {
  private readonly logger = new Logger(ApprovalService.name);
  private readonly underWay = new Set<Promise<unknown>>();

  constructor(
    @Inject(ApprovalStore) private readonly store: ApprovalStore,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(NotificationService) private readonly notifications: NotificationService,
  ) {}

  /** Whether the user has to agree to a call first. When that cannot be found out, they do. */
  async isNeeded(run: Asking, call: ToolCall, plugins: OpenPlugins): Promise<boolean> {
    const action = actionOf(call.tool, call.input);
    if (!action) return false;
    try {
      // Asked each time, because the user can take it back while a reply goes on.
      const connection = await this.connections.find(run.userId, action.app);
      if (isCovered(run, call, action)) return false;
      return !connection?.alwaysApproved.includes(action.id) || (await isException(call, action, plugins, run.progress));
    } catch (error) {
      this.logger.warn(`Could not tell whether ${call.tool} is allowed, so the user is asked: ${String(error)}`);
      return true;
    }
  }

  /**
   * Asks the user about the calls that the last step left open. False when there is nothing to ask after all, and
   * the reply can go on: it wanted the same as before, or something that cannot be done.
   */
  async ask(run: AskingRun, plugins: OpenPlugins, timeZone?: string): Promise<boolean> {
    const asked: Approval[] = [];
    const outputs: { call: ToolCall; output: ToolOutput }[] = [];
    // One after the other, so that they are asked in the order that Dolphin wants them.
    for (const call of openCalls(run.progress.steps)) {
      const known = approvalFor(run.approvals, call);
      if (known && isPending(known)) continue;
      const answer = answerFromBefore(askedBefore(run.approvals, call));
      const next = answer ?? (await this.questionFor(run, call, plugins, timeZone));
      if ("type" in next) outputs.push({ call, output: next });
      else asked.push(next);
    }
    run.approvals = [...run.approvals, ...asked];
    run.progress = { ...run.progress, steps: withOutputs(run.progress.steps, outputs) };
    return run.approvals.some(isPending);
  }

  /**
   * The same for a voice call, which goes on while the user decides. Gives what to put into the chat (`putForward`), and
   * for each call whether it is asked about, agreed to for good, or why it cannot be done. `before` is all that the call
   * has asked for so far. What is on its way already, in the same words, is not put there again.
   */
  async prepare({ userId, before }: { userId: string; before: Approval[] }, onCallId: string, calls: ToolCall[], plugins: OpenPlugins, timeZone?: string) {
    // A call can last an hour, so a yes to one change in a document covers no other.
    const run: Asking = { userId, approvals: [], progress: null };
    const wanted: Wanted[] = [];
    const results: ("asked" | "agreed" | ToolOutput)[] = [];
    for (const call of calls) {
      const same = askedBefore([...before, ...wanted.map(({ approval }) => approval)], call);
      if (same && (isPending(same) || (same.status === "approved" && same.output === null))) {
        results.push(isPending(same) ? "asked" : "agreed");
        continue;
      }
      // The model gives every call the same id now and then, and these end up in one step.
      const own = { ...call, callId: randomUUID(), step: 0 };
      const question = await this.questionFor(run, own, plugins, timeZone);
      if ("type" in question) {
        results.push(question);
        continue;
      }
      const onCall = { id: onCallId, purpose: purposeOf(call, question.app === "gmail" ? question.recipients : []) };
      const isAsked = await this.isNeeded(run, call, plugins);
      const isAlways = !isAsked && question.isException;
      const agreed = { status: "approved" as const, isAlways, isException: false, decidedAt: question.askedAt };
      wanted.push({ call: own, approval: { ...question, onCall, ...(!isAsked && agreed) } });
      results.push(isAsked ? "asked" : "agreed");
    }
    return { wanted, results };
  }

  /**
   * Does what the user has agreed to, and notes what came of the rest. False when the run should not go on: the
   * reply was paused, or another run has it. `open` opens the apps for one thing that was agreed to, and `onChange` is called after each.
   */
  async settle(run: AskingRun, open: (approval: Approval) => OpenPlugins, onChange: () => void): Promise<boolean> {
    for (const call of openCalls(run.progress.steps)) {
      const approval = approvalFor(run.approvals, call);
      if (approval?.status !== "approved" || approval.output) continue;
      const output = approval.startedAt
        ? await this.waitFor(run, approval)
        : await this.carryOut(run, approval, call, open);
      if (!output) return false;
      run.approvals = run.approvals.map((other) => (other === approval ? { ...approval, output } : other));
      onChange();
    }
    run.progress = { ...run.progress, steps: answered(run.progress.steps, run.approvals) };
    return !run.controller.signal.aborted;
  }

  /** What has begun is not called back, so a server that stops waits for it. */
  async whenDone(): Promise<void> {
    await Promise.allSettled([...this.underWay]);
  }

  /** For someone who has put the phone away. It says nothing of what it is about. */
  notify(userId: string, approvals: Approval[]): void {
    const [first, ...others] = approvals.filter(isPending);
    if (!first) return;
    this.notifications.tell(userId, {
      kind: "approvals",
      title: "Dolphin needs your approval",
      body: others.length > 0 ? `${others.length + 1} things are waiting for you.` : first.card.title,
      url: "/chat",
      tag: "approval",
    });
  }

  private async questionFor(run: Pick<Asking, "userId">, call: OpenCall, plugins: OpenPlugins, timeZone?: string): Promise<Approval | ToolOutput> {
    const { tool, input, callId, step } = call;
    const action = actionOf(tool, input);
    const connection = action && (await this.connections.find(run.userId, action.app));
    if (!action || !connection) return { type: "error-text", value: "This app is not connected, so nothing was done." };
    try {
      // Without knowing who gets a mail, there is nothing that the user could agree to.
      const mail = action.app === "gmail" && plugins.mail ? await plugins.mail.preview(tool, input) : null;
      const { card, pins } = await cardOf(call, action, { plugins, timeZone, mail });
      return {
        id: randomUUID(),
        callId,
        step,
        tool,
        key: keyOf(input),
        subject: subjectOf(tool, input),
        app: action.app,
        action: action.id,
        connectionId: connection.id,
        account: connection.externalAccount,
        vendorConnectionId: connection.vendorConnectionId,
        card,
        target: targetOf(input),
        recipients: mail ? [...mail.to, ...mail.cc, ...mail.bcc] : guestsIn(asInput(input)),
        ...(pins && { pins }),
        isException: connection.alwaysApproved.includes(action.id),
        status: "pending",
        isAlways: false,
        askedAt: new Date().toISOString(),
        decidedAt: null,
        startedAt: null,
        output: null,
      };
    } catch (error) {
      // Such as a conversation that is not there. The model can do something about that, and the user cannot.
      if (!(error instanceof ConnectorError)) this.logger.error(`Could not ask about ${tool}: ${String(error)}`);
      const why = error instanceof ConnectorError ? error.message : "It could not be prepared.";
      return { type: "error-text", value: `Nothing was done. ${why}` };
    }
  }

  /** Null when the run may not do it, or no longer waits for it. Once begun, it goes on to its end either way. */
  private async carryOut(
    run: AskingRun,
    approval: Approval,
    call: ToolCall,
    open: (approval: Approval) => OpenPlugins,
  ): Promise<ToolOutput | null> {
    const { userId, id: replyId } = run;
    if (!(await this.store.start(userId, run, approval.id))) return null;
    const work = (async () => {
      const refusal = await this.refusalOf(userId, approval);
      const output = refusal ?? (await carryOut(call, open(approval)));
      await saveEnd(
        () => this.store.finish(userId, replyId, approval.id, output),
        () => false,
        (error) => this.logger.error(`Could not note how ${approval.id} went: ${String(error)}`),
      );
      this.logger.log(`${call.tool} was approved, and ${output.type.startsWith("error") ? "failed" : "done"}`);
      return output;
    })();
    this.underWay.add(work);
    waitUntil(work);
    void work.finally(() => this.underWay.delete(work)).catch(() => {});
    return untilAborted(work, run.controller.signal);
  }

  /** The user agreed to it for the account that they saw. */
  private async refusalOf(userId: string, approval: Approval): Promise<ToolOutput | null> {
    const connection = await this.connections.find(userId, approval.app);
    if (connection?.status === "active" && isForAccount(approval, connection)) return null;
    return { type: "error-text", value: "The app was disconnected or connected to another account since the user agreed, so nothing was done." };
  }

  /** It was begun by a run that is gone. That may still end well, and otherwise nobody knows. */
  private async waitFor({ userId, id: replyId, controller: { signal } }: AskingRun, { id, startedAt }: Approval): Promise<ToolOutput | null> {
    const until = Date.parse(startedAt ?? "") + CARRY_OUT_MS;
    while (!signal.aborted) {
      const output = await this.store.outputOf(userId, replyId, id);
      if (output) return output;
      if (Date.now() > until) {
        const unknown: ToolOutput = { type: "error-text", value: NOBODY_KNOWS };
        await this.store.finish(userId, replyId, id, unknown);
        return (await this.store.outputOf(userId, replyId, id)) ?? unknown;
      }
      await delay(LOOK_AGAIN_MS, undefined, { signal }).catch(() => {});
    }
    return null;
  }
}

/** Models ask for the same thing twice now and then. The user has answered that already. */
function answerFromBefore(before: Approval | undefined): ToolOutput | null {
  if (before?.status === "declined") {
    return { type: "execution-denied", reason: "The user already said no to exactly this, so nothing was done. Do not try it again." };
  }
  const isDone = before?.status === "approved" && before.output !== null && !before.output.type.startsWith("error");
  return isDone ? { type: "json", value: { status: "already_done", note: "This was done just before, and not again." } } : null;
}

/**
 * Editing a document takes many small steps, and the user agreed to edit this one, or to make it. That holds until the
 * reply is over. Taking something away is asked about by itself, but for the text of a document that this reply has
 * written. So is an address that is opened, unless it stood on a card that they agreed to.
 */
function isCovered({ approvals, progress }: Asking, { input }: ToolCall, { app, id }: Action): boolean {
  if (app !== "google_docs" && app !== "google_sheets") return false;
  const target = targetOf(input);
  if (!target) return false;
  const agreed = approvals.filter(({ status }) => status === "approved");
  const isOwn = progress !== null && madeIn(progress).has(target);
  const isAgreed = id === "edit" && (isOwn || agreed.some((other) => other.app === app && other.action === "edit" && other.target === target));
  if (!isAgreed && !(isOwn && app === "google_docs" && id === "delete")) return false;
  const seen = agreed.map(({ card }) => [card.text, ...card.details.map(({ value }) => value)].join("\n")).join("\n");
  return loadedBy(input).every((address) => seen.includes(address));
}

/** The documents and spreadsheets that this reply has made. */
function madeIn({ steps }: ReplyProgress): Set<string> {
  return new Set(
    steps.flatMap(({ role, content }) =>
      role !== "tool"
        ? []
        : content.flatMap((part) => {
            if (part.type !== "tool-result" || part.output.type !== "json") return [];
            const isNew = MAKING_TOOLS.has(part.toolName);
            const id = isNew ? targetIdOf(part.output.value) : null;
            return id ? [id] : [];
          }),
    ),
  );
}

const MAKING_TOOLS = new Set([
  "docs_copy_document",
  "docs_create_document",
  "docs_create_document_markdown",
  "sheets_create_spreadsheet",
]);

function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const stop = () => resolve(null);
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}
