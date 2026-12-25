import type { AgentEvent, ReplyProgress } from "./types.ts";

/** The progress of a reply after an event. The same object when the event does not change it. */
export function advance(progress: ReplyProgress, event: AgentEvent): ReplyProgress {
  switch (event.type) {
    case "text":
      return { ...progress, text: progress.text + event.text };
    case "rewind":
      return { ...progress, text: event.text };
    case "step":
      return { steps: [...progress.steps, ...event.messages], text: "" };
    default:
      return progress;
  }
}
