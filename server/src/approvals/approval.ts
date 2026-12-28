import { createHash } from "node:crypto";

import type { ModelMessage } from "ai";

import { type OpenCall, openCalls, type ToolCall, type ToolOutput, withOutputs } from "../agent-core/index.ts";
import { type ConnectorId, CONNECTORS, isUnique } from "../connectors/catalog.ts";
import type { Pins } from "../connectors/reply-info.ts";
import { labelOf } from "./policy.ts";

/** What was right yesterday may be wrong by now, so nothing is done on a yes that comes later than this. */
export const LASTS_MS = 24 * 60 * 60_000;
/** A server that carries one out has let go of it by then, one way or the other. */
export const CARRY_OUT_MS = 75_000;

/** What the user sees before they decide. */
export interface Card {
  /** A question that a yes or no answers. */
  title: string;
  details: { label: string; value: string }[];
  /** What will be written, whole. */
  text: string | null;
  /** What is worth knowing before a yes. */
  hint: string | null;
  /** The hint says that something could be wrong here, or cannot be taken back. */
  isWarning: boolean;
  /** It cannot be taken back, or takes something away. */
  isRisky: boolean;
  /** What the button says then, such as "Delete". Not there in cards from before there was one. */
  yes?: string | null;
}

/** Something that Dolphin wants to do in an app of the user, and what the user said to it. */
export interface Approval {
  id: string;
  /** Which call of the reply it is about. What exactly will be done stays in the steps, and nothing else is done. */
  callId: string;
  /** Which message of the steps the call is in. */
  step: number;
  tool: string;
  /** Tells the same call from another one of the same tool. See `keyOf`. */
  key: string;
  /** In a few words, as in the steps that the app shows. */
  subject: string | null;
  app: ConnectorId;
  action: string;
  connectionId: string;
  /**
   * The account that the user saw, and what Composio calls it. Another one may be connected by the time they decide, and not
   * every app says whose it is.
   */
  account: string;
  vendorConnectionId?: string;
  card: Card;
  /** The document that it changes. A yes also covers what else this reply changes in it. */
  target: string | null;
  /** Who the user saw that it goes to: a mail, an invitation or a file. */
  recipients: string[];
  /** What has to be the same when it is done as it was on the card. */
  pins?: Pins;
  /** Only for what Dolphin wants to do on a voice call. */
  onCall?: {
    /** The message of the call. */
    id: string;
    /** What it is for, so that a changed one takes the place of the one before it. See `purposeOf`. */
    purpose: string;
  };
  /** The user had said yes to it, and went on with something else before it was done. */
  wasApproved?: boolean;
  /** Asked about although the user allows this kind of thing for good. */
  isException: boolean;
  /** `cancelled`: the user went on with something else. */
  status: "pending" | "approved" | "declined" | "expired" | "cancelled";
  /** The user does not want to be asked about this kind of thing again. */
  isAlways: boolean;
  askedAt: string;
  decidedAt: string | null;
  /** Set before anything is done. When there is no `output` for long after it, nobody knows whether it was. */
  startedAt: string | null;
  output: ToolOutput | null;
}

export type Decision = "approve" | "always" | "decline";

/** What the app gets. Once it is decided, only what it was about, as in the steps. */
export interface ApprovalView {
  id: string;
  tool: string;
  subject: string | null;
  app: { id: ConnectorId; name: string; account: string };
  status: Approval["status"];
  isAlways: boolean;
  /** How it went, once the user has agreed. */
  outcome: "running" | "done" | "failed" | null;
  /** `unknown`: it counts as failed, but it may have been done. `partly`: it counts as done, but not all of it was. */
  remark?: "unknown" | "partly";
  /** How much of the reply's text was there before it. */
  at: number;
  card: Card | null;
  /** What "always" would allow, such as "Send mail". Null when it is allowed already, and this is an exception. */
  scope: string | null;
}

export function approvalsOf({ approvals }: { approvals: unknown }): Approval[] {
  return (approvals ?? []) as Approval[];
}

/** As it is now: one that waits for too long is over, whether or not anyone has noted that. */
export function statusOf({ status, askedAt }: Pick<Approval, "status" | "askedAt">, now = Date.now()): Approval["status"] {
  return status === "pending" && now - Date.parse(askedAt) > LASTS_MS ? "expired" : status;
}

/** Whether an app is still connected with the account that the user saw. Signing in to the same one again changes nothing. */
export function isForAccount({ app, account, vendorConnectionId }: Approval, now: { externalAccount: string; vendorConnectionId: string }): boolean {
  if (isUnique(app, account) || vendorConnectionId === undefined) return now.externalAccount === account;
  return now.vendorConnectionId === vendorConnectionId;
}

export function isPending(approval: Approval): boolean {
  return statusOf(approval) === "pending";
}

export function approvalFor(approvals: Approval[], { callId, step }: Pick<OpenCall, "callId" | "step">): Approval | undefined {
  return approvals.find((approval) => approval.callId === callId && approval.step === step);
}

export function outcomeOf({ status, output }: Approval): ApprovalView["outcome"] {
  if (status !== "approved") return null;
  if (output === null) return "running";
  return output.type.startsWith("error") ? "failed" : "done";
}

/** All that say so begin like this: see `uncertainChange`, `NOBODY_KNOWS` and the mail that may have been sent. */
const NOT_KNOWN = /^It is not known whether/;

function remarkOf({ output }: Approval): ApprovalView["remark"] {
  if (output?.type === "error-text") return NOT_KNOWN.test(output.value) ? "unknown" : undefined;
  const value = output?.type === "json" ? output.value : null;
  const isPartly = typeof value === "object" && value !== null && "failed" in value && Array.isArray(value.failed) && value.failed.length > 0;
  return isPartly ? "partly" : undefined;
}

export function toView(approval: Approval, at: number): ApprovalView {
  const { id, tool, subject, app, action, account, card, isAlways } = approval;
  const status = statusOf(approval);
  const remark = remarkOf(approval);
  return {
    id,
    tool,
    subject,
    app: { id: app, name: CONNECTORS[app].name, account },
    status,
    isAlways,
    outcome: outcomeOf(approval),
    ...(remark && { remark }),
    at,
    card: status === "pending" ? card : null,
    scope: approval.isException ? null : labelOf({ app, id: action }),
  };
}

const REFUSALS = {
  declined:
    "The user said no, so nothing was done. Do not try it again, and do not do it in another way. Say in one short sentence that you left it, and offer to change it.",
  cancelled:
    "The user wrote something else before they agreed, so nothing was done. When their next message still wants this, or wants it changed, use the tool again.",
  expired: "The user did not answer in time, so nothing was done. Do it only when they ask for it again.",
};

/** Null while there is nothing to say yet: the user has not decided, or it is being done. */
function outputOf(approval: Approval | undefined): ToolOutput | null {
  const status = approval ? statusOf(approval) : "pending";
  if (status === "approved") return approval?.output ?? null;
  return status === "pending" ? null : { type: "execution-denied", reason: REFUSALS[status] };
}

/** The steps with what came of each call that the user has decided about. The others stay open. */
export function answered(steps: ModelMessage[], approvals: Approval[]): ModelMessage[] {
  const outputs = openCalls(steps).flatMap((call) => {
    const output = outputOf(approvalFor(approvals, call));
    return output ? [{ call, output }] : [];
  });
  return withOutputs(steps, outputs);
}

/** The same for somebody who only reads what happened. The model cannot read a call without a result, so none is left. */
export function closed(steps: ModelMessage[], approvals: Approval[]): ModelMessage[] {
  const known = answered(steps, approvals);
  const outputs = openCalls(known).map((call) => {
    const isApproved = approvalFor(approvals, call)?.status === "approved";
    const output: ToolOutput = isApproved
      ? { type: "text", value: "This is being done right now." }
      : { type: "execution-denied", reason: "The user has not agreed to this yet, so nothing was done." };
    return { call, output };
  });
  return withOutputs(known, outputs);
}

/**
 * The user went on with something else, or the time is over. That goes for what they said yes to as well while
 * another question was open: nothing is done before all of them are answered.
 */
export function cancelled(approvals: Approval[]): Approval[] {
  const decidedAt = new Date().toISOString();
  return approvals.map((approval) => {
    if (approval.status === "approved" && approval.startedAt === null) return { ...approval, status: "cancelled", wasApproved: true, decidedAt };
    if (approval.status !== "pending") return approval;
    return { ...approval, status: isPending(approval) ? "cancelled" : "expired", decidedAt };
  });
}

/** What the user says to one of them. With "always", others of the same kind need no answer of their own. */
export function decided(approvals: Approval[], id: string, decision: Decision): Approval[] {
  const asked = approvals.find((approval) => approval.id === id);
  if (!asked) return approvals;
  const decidedAt = new Date().toISOString();
  return approvals.map((approval) => {
    if (!isPending(approval)) return approval;
    if (approval.id === id) {
      return { ...approval, status: decision === "decline" ? "declined" : "approved", isAlways: decision === "always", decidedAt };
    }
    const isCovered =
      decision === "always" && !approval.isException && approval.app === asked.app && approval.action === asked.action;
    return isCovered ? { ...approval, status: "approved", isAlways: true, decidedAt } : approval;
  });
}

/** The same for a call that asks for exactly the same. */
export function keyOf(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input) ?? "").digest("base64url");
}

/** Whether a reply only holds what a voice call asked for. Dolphin goes on with it on the line, and not in the chat. */
export function isOfCall(approvals: Approval[], callId?: string): boolean {
  return approvals.some(({ onCall }) => onCall !== undefined && (callId === undefined || onCall.id === callId));
}

/** What says which event is changed and how, and not what of it. */
const NO_CHANGE = new Set(["eventId", "calendarId", "timezone", "sendUpdates"]);

/**
 * The same for something and for the same with a change in it: a mail to the same people about the same, or an event with
 * that name on that day. When in doubt they are two things, because one more card can be seen and one that is gone cannot.
 */
export function purposeOf({ tool, input }: ToolCall, recipients: string[]): string {
  const values = (input ?? {}) as Record<string, unknown>;
  const { threadId, messageId, eventId, subject, summary, startDatetime, startDate } = values;
  if (tool === "patch_event") {
    // Moving an event and giving it a place are two things, and another time for it is not.
    const changes = Object.keys(values).flatMap((key) => (NO_CHANGE.has(key) ? [] : [key.replace(/^(start|end)Time$/, "time")]));
    return JSON.stringify([tool, eventId, ...[...new Set(changes)].sort()]);
  }
  const day = String(startDatetime ?? startDate ?? "").slice(0, 10);
  const name = String(subject ?? summary ?? "").trim().toLowerCase();
  const about = [...recipients.map((address) => address.toLowerCase()).sort(), eventId, threadId ?? messageId, name, day].filter(Boolean);
  return JSON.stringify([tool, ...(about.length > 0 ? about : [keyOf(input)])]);
}

/** Nothing of it has begun: the user has not answered, or has said yes while something beside it still waits. */
export function isOnHold(approval: Approval): boolean {
  return isPending(approval) || (approval.status === "approved" && approval.startedAt === null && approval.output === null);
}

/** A changed one takes the place of the one before it, also when the user has said yes to that already. */
export function superseded(approvals: Approval[], by: Approval[]): Approval[] {
  const purposes = new Set(by.map(({ onCall }) => onCall?.purpose));
  const decidedAt = new Date().toISOString();
  return approvals.map((approval) =>
    isOnHold(approval) && purposes.has(approval.onCall?.purpose) ? { ...approval, status: "cancelled", decidedAt } : approval,
  );
}

/** What this reply has asked about already, in the same words. */
export function askedBefore(approvals: Approval[], { tool, input }: ToolCall): Approval | undefined {
  const key = keyOf(input);
  return approvals.filter((approval) => approval.tool === tool && approval.key === key).at(-1);
}
