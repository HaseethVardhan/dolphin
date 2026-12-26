import type { JobRow, SubtaskRow } from "./job.store.ts";

/** What is under way, for the model. */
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
    const minutes = Math.round((Date.now() - createdAt.getTime()) / 60_000);
    const titlesOf = (isDone: boolean) =>
      parts
        .filter((part) => (part.status !== "working") === isDone)
        .map((part) => part.title)
        .join(", ");
    return `${name}, started ${minutes < 1 ? "just now" : `${minutes} min ago`}. Done: ${titlesOf(true) || "nothing yet"}. Still on: ${titlesOf(false)}.`;
  });
  return `Under way right now: ${lines.join(" ")}`;
}
