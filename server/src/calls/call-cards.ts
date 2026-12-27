import { type Approval, approvalsOf, isOnHold, isPending } from "../approvals/approval.ts";
import { shorten } from "../agent-core/runtime/messages.ts";

const LONGEST_RESULT = 1_500;
const LONGEST_VALUE = 80;
/** What came of the ones before these was told when it happened. */
const LATEST = 5;

type State = "waiting" | "on hold" | "under way" | "done" | "failed" | "declined" | "gone";

function stateOf(approval: Approval): State {
  const { status, output } = approval;
  if (isPending(approval)) return "waiting";
  if (status === "declined") return "declined";
  if (status !== "approved") return "gone";
  if (isOnHold(approval)) return "on hold";
  if (output === null) return "under way";
  return output.type.startsWith("error") ? "failed" : "done";
}

/** The card as the user knows it: its question, and who or what it is about. */
export function nameOf({ card: { title, details } }: Approval): string {
  const about = details.map(({ label, value }) => `${label}: ${shorten(value, LONGEST_VALUE)}`).slice(0, 3).join(", ");
  return about ? `"${title}" ${about}` : `"${title}"`;
}

const IN_WORDS: Record<State, string> = {
  waiting: "on their screen, waiting for a tap on Approve or Decline, NOT done",
  "on hold": "approved, but NOT done before they have answered what else is on their screen",
  "under way": "approved, and being done",
  done: "approved and done",
  failed: "approved, but it did NOT work",
  declined: "declined, NOT done",
  gone: "taken off their screen because they went on with something else, NOT done",
};

/** What this call has asked for and how each stands, as it is right now. It stands in the instructions, so it is always true. */
export function describeCards(replies: { approvals: unknown }[]): string {
  const approvals = replies.flatMap(approvalsOf).slice(-LATEST);
  if (approvals.length === 0) return "";
  const lines = approvals.map((approval) => {
    const state = stateOf(approval);
    return `- ${state === "waiting" ? `[${approval.id}] ` : ""}${nameOf(approval)}: ${IN_WORDS[state]}.`;
  });
  return `\n\nWhat you asked for in their apps during this call, and how it stands right now:\n${lines.join("\n")}\n\n`;
}

/** What Dolphin is told once the user has answered. Null when there is nothing to say, because they went on with something else. */
export function answersTo(approvals: Approval[]): string | null {
  const lines = approvals.flatMap((approval) => {
    const state = stateOf(approval);
    if (state === "gone") {
      return approval.wasApproved ? [`- ${nameOf(approval)}: NOT done. They had approved it, but wrote something else in the chat before it could be done. Ask whether they still want it.`] : [];
    }
    if (state === "waiting" || state === "on hold" || state === "under way") return [`- ${nameOf(approval)}: nobody knows whether it was done. They have to look in the app.`];
    return [`- ${nameOf(approval)}: ${IN_WORDS[state]}.${resultOf(approval)}`];
  });
  if (lines.length === 0) return null;
  return [
    "[They have answered what was on their screen:",
    ...lines,
    "Say what came of it in one short sentence. After a decline say only that you left it. When something that they asked for is still to be done after this, go on with it now.]",
  ].join("\n");
}

function resultOf({ output }: Approval): string {
  if (!output || output.type === "execution-denied") return "";
  const value = "value" in output ? output.value : null;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text ? ` The app says: ${text.slice(0, LONGEST_RESULT)}` : "";
}
