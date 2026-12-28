import type { JobRow, SubtaskRow } from "./job.store.ts";

/**
 * What is under way, for the model. It says when something began and not how long ago: this stands before the chat, and
 * each time it changes, the provider has to read the whole chat anew.
 */
export function describeWork(
  jobs: Pick<JobRow, "id" | "title" | "status" | "createdAt">[],
  subtasks: Pick<SubtaskRow, "jobId" | "kind" | "title" | "status">[],
): string {
  if (jobs.length === 0) return "Nothing is under way right now.";
  const lines = jobs.map(({ id, title, status, createdAt }) => {
    const parts = subtasks.filter(({ jobId }) => jobId === id);
    const name = `"${title}" (id ${id.slice(0, 8)})`;
    if (status === "ready" || parts.some(({ kind }) => kind === "answer")) {
      return `${name} is almost done, and its result comes right after this reply. Do not give it now.`;
    }
    const titlesOf = (isDone: boolean) =>
      parts
        .filter((part) => (part.status !== "working") === isDone)
        .map((part) => part.title)
        .join(", ");
    return `${name}, started at ${timeOf(createdAt)} in India. Done: ${titlesOf(true) || "nothing yet"}. Still on: ${titlesOf(false)}.`;
  });
  return `Under way right now: ${lines.join(" ")}`;
}

function timeOf(date: Date): string {
  return date.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
}
