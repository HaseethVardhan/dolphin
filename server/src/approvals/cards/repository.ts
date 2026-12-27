import { hasBranch, noSuchBranch, plainContentOf } from "../../connectors/github/github-content.ts";
import { asInput, type CardContext, type Description, find, type Input, listOf, lookUp, numberOf, seek, textOf } from "./values.ts";

const VERDICTS: Record<string, string> = { APPROVE: "Approve", REQUEST_CHANGES: "Ask for changes", COMMENT: "Only a comment" };
const MERGES: Record<string, string> = { merge: "With a merge commit", squash: "As one commit", rebase: "Rebased" };
const REASONS: Record<string, string> = { completed: "Done", not_planned: "Not planned", reopened: "Opened again" };
/** GitHub runs what is in there by itself. */
const RUNS_BY_ITSELF = /^\.github\/(?:workflows|actions)\//i;

export async function describeRepository(tool: string, input: Input, context: CardContext): Promise<Description> {
  const { plugins } = context;
  const { owner, repo } = input;
  const [pull, issue, run] = [numberOf(input.pull_number), numberOf(input.issue_number), numberOf(input.run_id)];
  const isCommit = tool === "github_create_or_update_file";
  const [facts, file] = await Promise.all([
    pull !== null
      ? lookUp(plugins.github?.getPullRequest({ owner, repo, pull_number: pull }))
      : issue !== null
        ? lookUp(plugins.github?.getIssue({ owner, repo, issue_number: issue }))
        : run !== null
          ? lookUp(plugins.github?.getWorkflowRun({ owner, repo, run_id: run }))
          : null,
    isCommit ? aboutFile(input, context) : null,
  ]);
  const title = find(facts, "title");
  const numbered = (number: number) => [`#${number}`, title].filter(Boolean).join(" ");
  const head = asInput(seek(facts, "head"));
  const sha = pull === null ? null : textOf(head.sha);
  return {
    details: [
      { label: "Repository", value: [owner, repo].flatMap((part) => textOf(part) ?? []).join("/") },
      { label: "Pull request", value: pull === null ? null : numbered(pull) },
      { label: "From", value: pull === null ? null : find(head, "label") },
      { label: "Changes", value: pull === null ? null : changesIn(facts) },
      { label: "Issue", value: issue === null ? null : numbered(issue) },
      { label: "Run", value: run === null ? null : [find(facts, "name"), find(facts, "head_branch"), `number ${numberOf(seek(facts, "run_number")) ?? run}`].filter(Boolean).join(", ") },
      { label: "Job", value: numberOf(input.job_id)?.toString() ?? null },
      { label: "Title", value: textOf(input.title) },
      { label: "Branches", value: textOf(input.head) && `${textOf(input.head)} into ${textOf(input.base)}` },
      { label: "Draft", value: input.draft === true ? "Yes" : null },
      { label: "File", value: textOf(input.path) },
      { label: "Branch", value: file?.branch ?? textOf(input.ref) },
      { label: "Message", value: textOf(input.message) ?? textOf(input.commit_title) },
      { label: "Workflow", value: input.workflow_id === undefined ? null : String(input.workflow_id) },
      { label: "With", value: input.inputs === undefined ? null : typeof input.inputs === "string" ? input.inputs : JSON.stringify(input.inputs), isWhole: true },
      { label: "Verdict", value: VERDICTS[textOf(input.event) ?? ""] ?? null },
      { label: "State", value: [textOf(input.state), REASONS[textOf(input.state_reason) ?? ""]].filter(Boolean).join(", ").toLowerCase().replace(/^./, (first) => first.toUpperCase()) },
      { label: "Labels", value: namesOr(input.labels) },
      { label: "Assigned to", value: namesOr(input.assignees) },
      { label: "Milestone", value: textOf(input.milestone) },
      { label: "How", value: MERGES[textOf(input.merge_method) ?? ""] ?? null },
    ],
    text: isCommit ? plainContentOf(String(input.content ?? "")) : withComments(input),
    warnings: [
      file?.isThere === true && "This takes the place of the file that is there.",
      RUNS_BY_ITSELF.test(textOf(input.path) ?? "") && "GitHub runs what is in this file by itself.",
      pull !== null && !sha && "Dolphin could not look at what is in it.",
    ],
    // Whoever opened it can add more until the user taps.
    ...(sha && { pins: { sha } }),
  };
}

function changesIn(facts: unknown): string | null {
  const [files, more, less] = [seek(facts, "changed_files"), seek(facts, "additions"), seek(facts, "deletions")].map(numberOf);
  return files === null ? null : `${files} ${files === 1 ? "file" : "files"}, ${more ?? 0} lines added, ${less ?? 0} taken away`;
}

/** An empty list takes away those that are there. */
function namesOr(value: unknown): string | null {
  return Array.isArray(value) ? value.join(", ") || "None any more" : null;
}

function withComments(input: Input): string | null {
  const words = textOf(input.body) ?? textOf(input.commit_message);
  const comments = listOf(input.comments).map(asInput).map(({ path, line, body }) => `${path}${line === undefined ? "" : `, line ${line}`}: ${body}`);
  return [words, ...comments].filter(Boolean).join("\n\n") || null;
}

/** Without the branch the commit would go to the main one, which can put it live. */
async function aboutFile(input: Input, { plugins: { github } }: CardContext): Promise<{ branch: string; isThere: boolean }> {
  const { owner, repo, path } = input;
  const branch = textOf(input.branch);
  if (!github) return { branch: branch ?? "The main one", isThere: false };
  const isKnown = !branch || (await hasBranch((query) => github.listCommits(query), { owner, repo, branch }));
  if (!isKnown && input.isNewBranch !== true) throw noSuchBranch(branch);
  const file = isKnown ? await lookUp(github.getRepositoryContent({ owner, repo, path, ...(branch && { ref: branch }) })) : null;
  return { branch: !branch ? "The main one" : isKnown ? branch : `${branch}, a new one`, isThere: seek(file, "sha") !== undefined };
}
