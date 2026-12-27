import { EventEmitter, on } from "node:events";

import {
  advance,
  type AgentEvent,
  isHidden,
  type ReplyProgress,
  subjectOf,
} from "../agent-core/index.ts";
import { type Approval, approvalsOf } from "../approvals/approval.ts";
import {
  type AssistantMessage,
  type MessageRow,
  progressOf,
  type ToolStep,
  toReply,
} from "./chat-message.ts";

/** `reply` replaces everything the app has of a reply. `text` goes after what it has. */
export type ReplyEvent = { type: "reply"; reply: AssistantMessage } | { type: "text"; text: string };

/** A reply while this server is writing it. */
export class ReplyRun {
  readonly id: string;
  readonly userId: string;
  readonly runId: string;
  readonly row: MessageRow;
  readonly controller = new AbortController();
  /** Resolves once the run has ended and its last state is saved. */
  done: Promise<void> = Promise.resolve();

  progress: ReplyProgress;
  /** What this reply has asked the user about. */
  approvals: Approval[];
  /** The tools of the step that is not finished. */
  private calls: (Omit<ToolStep, "id" | "at"> & { callId: string })[] = [];
  private isRetrying = false;
  private readonly emitter = new EventEmitter().setMaxListeners(0);

  constructor(row: MessageRow, runId: string) {
    this.row = row;
    this.id = row.id;
    this.userId = row.userId;
    this.runId = runId;
    this.progress = progressOf(row);
    this.approvals = approvalsOf(row);
  }

  apply(event: AgentEvent): void {
    const canAppend = this.progress.text !== "" && !this.isRetrying;
    this.progress = advance(this.progress, event);
    this.isRetrying = event.type === "retrying";

    switch (event.type) {
      case "text":
        if (canAppend) return this.emit(event);
        break;
      case "tool-call":
        if (isHidden(event.tool)) break;
        this.calls.push({
          callId: event.callId,
          tool: event.tool,
          status: "running",
          subject: subjectOf(event.tool, event.input),
        });
        break;
      case "tool-result":
      case "tool-error": {
        const status = event.type === "tool-result" ? "done" : "failed";
        this.calls = this.calls.map((call) =>
          call.callId === event.callId ? { ...call, status } : call,
        );
        break;
      }
      case "tool-held":
        this.calls = this.calls.filter(({ callId }) => callId !== event.callId);
        break;
      case "step":
      case "retrying":
        this.calls = [];
        break;
    }
    this.emit({ type: "reply", reply: this.snapshot() });
  }

  snapshot(): AssistantMessage {
    const visibleProgress =
      this.calls.length > 0 ? { ...this.progress, text: "" } : this.progress;
    const reply = toReply(this.row, visibleProgress, this.approvals);
    const calls = this.calls.map(({ tool, status, subject }, index) => ({
      id: String(reply.steps.length + index),
      tool,
      status,
      subject,
      at: reply.text.length,
    }));
    return { ...reply, steps: [...reply.steps, ...calls], isRetrying: this.isRetrying };
  }

  /** Someone has the chat open, and sees what happens. */
  isWatched(): boolean {
    return this.emitter.listenerCount("event") > 0;
  }

  /** Tells those who watch that something changed besides what `apply` was told. */
  show(): void {
    this.emit({ type: "reply", reply: this.snapshot() });
  }

  /** The reply as it is now, then every change until the run ends. */
  async *follow(signal: AbortSignal): AsyncGenerator<ReplyEvent> {
    const events = on(this.emitter, "event", { signal, close: ["end"] });
    yield { type: "reply", reply: this.snapshot() };
    for await (const [event] of events) yield event;
  }

  end(): void {
    this.emitter.emit("end");
  }

  private emit(event: ReplyEvent): void {
    this.emitter.emit("event", event);
  }
}
