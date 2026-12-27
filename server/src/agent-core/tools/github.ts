import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { githubAccessSchema } from "./github-access.ts";

const LONGEST_SUBJECT = 60;

const owner = z.string().trim().min(1).describe("Repository owner username or organization name (case-insensitive).");
const repo = z.string().trim().min(1).describe("Repository name without the `.git` extension.");
const workflowId = z
  .union([z.number().int(), z.string().trim().min(1)])
  .describe("Numeric workflow ID or workflow filename (e.g. `ci.yml`).");
const workflowRunStatus = z.enum([
  "completed",
  "action_required",
  "cancelled",
  "failure",
  "neutral",
  "skipped",
  "stale",
  "success",
  "timed_out",
  "in_progress",
  "queued",
  "requested",
  "waiting",
  "pending",
]);

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
}

export function githubRepoOf(input: Record<string, unknown>): string | null {
  const o = typeof input.owner === "string" ? input.owner.trim() : "";
  const r = typeof input.repo === "string" ? input.repo.trim() : "";
  if (o && r) return shorten(`${o}/${r}`, LONGEST_SUBJECT);
  return clean(input.repo) ?? clean(input.owner);
}

export function githubQueryOf(input: Record<string, unknown>): string | null {
  return clean(input.query);
}

export function githubTitleOrRepoOf(input: Record<string, unknown>): string | null {
  return clean(input.title) ?? githubRepoOf(input);
}

const findRepositories = tool({
  description:
    "Search GitHub repositories by keywords, language, stars, topics, or ownership. Set `for_authenticated_user: true` to search only repositories accessible to the connected user (including private repos).",
  inputSchema: z.object({
    query: z.string().trim().min(1).describe("Search query for repository name, description, or README."),
    owner: z.string().trim().optional().describe("Filter by specific user or organization."),
    topic: z.string().trim().optional(),
    language: z.string().trim().optional(),
    archived: z.boolean().optional(),
    min_stars: z.number().int().min(0).optional(),
    max_stars: z.number().int().min(0).optional(),
    min_forks: z.number().int().min(0).optional(),
    fork_filter: z.enum(["include", "exclude", "only"]).optional(),
    sort: z.enum(["stars", "forks", "help-wanted-issues", "updated"]).optional(),
    order: z.enum(["desc", "asc"]).optional(),
    response_detail: z.enum(["minimal", "full"]).optional(),
    for_authenticated_user: z.boolean().optional(),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.findRepositories(input),
});

const listRepositories = tool({
  description:
    "List repositories accessible to the connected GitHub user. Do not combine `type` with `visibility` or `affiliation` (GitHub rejects that with 422).",
  inputSchema: z.object({
    visibility: z.enum(["all", "public", "private"]).optional(),
    affiliation: z.string().trim().optional().describe("Comma-separated: owner, collaborator, organization_member."),
    type: z.enum(["all", "owner", "public", "private", "member"]).optional(),
    sort: z.enum(["created", "updated", "pushed", "full_name"]).optional(),
    direction: z.enum(["asc", "desc"]).optional(),
    since: z.string().trim().optional().describe("ISO 8601 timestamp."),
    before: z.string().trim().optional().describe("ISO 8601 timestamp."),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.listRepositories(input),
});

const getRepository = tool({
  description: "Get detailed information, settings, and metadata for a GitHub repository.",
  inputSchema: z.object({ owner, repo }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getRepository(input),
});

const getRepositoryReadme = tool({
  description: "Read a GitHub repository's README file (automatically decoded to text when UTF-8).",
  inputSchema: z.object({
    owner,
    repo,
    ref: z.string().trim().optional().describe("Branch name, tag name, or commit SHA."),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getRepositoryReadme(input),
});

const getRepositoryContent = tool({
  description:
    "Read a file's contents (decoded to text when UTF-8) or list a directory's contents in a GitHub repository. Pass `path: \"\"` for the root directory. Pass branch/tag/commit in `ref`, never in `path`.",
  inputSchema: z.object({
    owner,
    repo,
    path: z.string().describe("File or directory path inside the repository (`\"\"` for root)."),
    ref: z.string().trim().optional().describe("Branch name, tag name, or commit SHA."),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getRepositoryContent(input),
});

const getTree = tool({
  description:
    "List files and directories in a GitHub repository tree at a branch, tag, commit SHA, or tree SHA. Set `recursive: true` to fetch the full nested file tree.",
  inputSchema: z.object({
    owner,
    repo,
    tree_sha: z.string().trim().min(1).describe("Branch name (e.g. `main`), tag, commit SHA, or tree SHA."),
    recursive: z.boolean().optional().describe("Set true to recursively list all nested files and directories."),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getTree(input),
});

const createOrUpdateFile = tool({
  description:
    "Create or update a file in a GitHub repository with a commit message. Plain text content is automatically Base64-encoded. Omit `sha` to let the action fetch it automatically when updating.",
  inputSchema: z.object({
    owner,
    repo,
    path: z.string().trim().min(1).describe("File path in the repository."),
    message: z.string().trim().min(1).describe("Commit message."),
    content: z.string().describe("New file content (plain text or Base64)."),
    branch: z.string().trim().optional().describe("Target branch (defaults to repository default branch)."),
    sha: z.string().trim().optional().describe("Existing blob SHA when updating a file."),
    author__name: z.string().trim().optional(),
    author__email: z.string().trim().optional(),
    author__date: z.string().trim().optional(),
    committer__name: z.string().trim().optional(),
    committer__email: z.string().trim().optional(),
    committer__date: z.string().trim().optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.createOrUpdateFile(input),
});

const listCommits = tool({
  description: "View commit history for a GitHub repository, branch, path, author, or date range.",
  inputSchema: z.object({
    owner,
    repo,
    sha: z.string().trim().optional().describe("Branch name or commit SHA to start listing from."),
    path: z.string().trim().optional().describe("Only commits containing this file path."),
    author: z.string().trim().optional().describe("GitHub login or email address."),
    committer: z.string().trim().optional(),
    since: z.string().trim().optional().describe("ISO 8601 timestamp."),
    until: z.string().trim().optional().describe("ISO 8601 timestamp."),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.listCommits(input),
});

const getCommit = tool({
  description: "Get full details (message, author, stats, changed files) for a specific commit or ref.",
  inputSchema: z.object({
    owner,
    repo,
    ref: z.string().trim().min(1).describe("Commit SHA, branch name, or tag name."),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getCommit(input),
});

const createIssue = tool({
  description: "Create a new issue in a GitHub repository.",
  inputSchema: z.object({
    owner,
    repo,
    title: z.string().trim().min(1).describe("Issue title."),
    body: z.string().optional().describe("Issue description in Markdown."),
    type: z.string().trim().optional(),
    labels: z.array(z.string()).optional(),
    status: z.string().trim().optional(),
    assignee: z.string().trim().optional(),
    assignees: z.array(z.string()).optional(),
    milestone: z.string().trim().optional(),
    parent_issue_id: z.number().int().optional(),
    issue_field_values: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.createIssue(input),
});

const getIssue = tool({
  description: "Read a GitHub issue and its details by issue number.",
  inputSchema: z.object({
    owner,
    repo,
    issue_number: z.number().int().min(1),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getIssue(input),
});

const updateIssue = tool({
  description: "Update a GitHub issue's title, description, state (`open`/`closed`), labels, assignees, or milestone.",
  inputSchema: z.object({
    owner,
    repo,
    issue_number: z.number().int().min(1),
    title: z.string().trim().optional(),
    body: z.string().optional(),
    type: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
    state: z.enum(["open", "closed"]).optional(),
    state_reason: z.enum(["completed", "not_planned", "reopened"]).optional(),
    labels: z.array(z.string()).optional(),
    status: z.string().trim().optional(),
    assignee: z.string().trim().optional(),
    assignees: z.array(z.string()).optional(),
    milestone: z.string().trim().optional(),
    duplicate_issue_id: z.number().int().optional(),
    issue_field_values: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.updateIssue(input),
});

const createIssueComment = tool({
  description: "Add a comment to a GitHub issue (or pull request conversation thread).",
  inputSchema: z.object({
    owner,
    repo,
    issue_number: z.number().int().min(1),
    body: z.string().trim().min(1).describe("Comment text in Markdown."),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.createIssueComment(input),
});

const listPullRequests = tool({
  description: "List pull requests in a GitHub repository.",
  inputSchema: z.object({
    owner,
    repo,
    state: z.enum(["open", "closed", "all"]).optional(),
    head: z.string().trim().optional().describe("Filter by head branch (`user:ref-name` or `org:ref-name`)."),
    base: z.string().trim().optional().describe("Filter by base branch name."),
    sort: z.enum(["created", "updated", "popularity", "long-running"]).optional(),
    direction: z.enum(["asc", "desc"]).optional(),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.listPullRequests(input),
});

const getPullRequest = tool({
  description: "Get full details of a GitHub pull request by its pull number.",
  inputSchema: z.object({
    owner,
    repo,
    pull_number: z.number().int().min(1),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getPullRequest(input),
});

const createPullRequest = tool({
  description: "Create a new pull request in a GitHub repository.",
  inputSchema: z.object({
    owner,
    repo,
    head: z.string().trim().min(1).describe("Source branch with your changes."),
    base: z.string().trim().min(1).describe("Target branch to merge into."),
    title: z.string().trim().optional(),
    body: z.string().optional(),
    head_repo: z.string().trim().optional(),
    draft: z.boolean().optional(),
    issue: z.number().int().min(1).optional().describe("Optional existing issue number to convert to a PR."),
    maintainer_can_modify: z.boolean().optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.createPullRequest(input),
});

const createPullRequestReview = tool({
  description:
    "Submit a review on a GitHub pull request (`APPROVE`, `REQUEST_CHANGES`, or `COMMENT`). `body` is required for `REQUEST_CHANGES` and `COMMENT`. Omitting `event` creates a pending review.",
  inputSchema: z.object({
    owner,
    repo,
    pull_number: z.number().int().min(1),
    event: z.enum(["APPROVE", "REQUEST_CHANGES", "COMMENT"]).optional(),
    body: z.string().optional(),
    commit_id: z.string().trim().optional(),
    comments: z
      .array(
        z.object({
          path: z.string().min(1),
          body: z.string().min(1),
          line: z.number().int().optional(),
          start_line: z.number().int().optional(),
          side: z.string().optional(),
          start_side: z.string().optional(),
        }),
      )
      .optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.createPullRequestReview(input),
});

const mergePullRequest = tool({
  description: "Merge an open and mergeable GitHub pull request.",
  inputSchema: z.object({
    owner,
    repo,
    pull_number: z.number().int().min(1),
    merge_method: z.enum(["merge", "squash", "rebase"]).optional(),
    commit_title: z.string().optional(),
    commit_message: z.string().optional(),
    sha: z.string().trim().optional().describe("Expected head commit SHA to guard against concurrent updates."),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.mergePullRequest(input),
});

const dispatchWorkflow = tool({
  description:
    "Manually trigger a GitHub Actions workflow via `workflow_dispatch`, optionally passing workflow inputs and a branch/tag `ref`.",
  inputSchema: z.object({
    owner,
    repo,
    workflow_id: workflowId,
    ref: z.string().trim().min(1).describe("Git branch or tag name to run the workflow on."),
    inputs: z
      .union([z.string(), z.record(z.string(), z.unknown())])
      .optional()
      .describe("Workflow inputs as a JSON string or key-value object matching `on.workflow_dispatch.inputs`."),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.dispatchWorkflow(input),
});

const listWorkflowRuns = tool({
  description: "List GitHub Actions workflow runs for a repository.",
  inputSchema: z.object({
    owner,
    repo,
    actor: z.string().trim().optional(),
    branch: z.string().trim().optional(),
    event: z.string().trim().optional(),
    status: workflowRunStatus.optional(),
    created: z.string().trim().optional(),
    head_sha: z.string().trim().optional(),
    check_suite_id: z.number().int().optional(),
    exclude_pull_requests: z.boolean().optional(),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.listWorkflowRuns(input),
});

const listWorkflowRunsForWorkflow = tool({
  description: "List executions of a specific GitHub Actions workflow.",
  inputSchema: z.object({
    owner,
    repo,
    workflow_id: workflowId,
    actor: z.string().trim().optional(),
    branch: z.string().trim().optional(),
    event: z.string().trim().optional(),
    status: workflowRunStatus.optional(),
    created: z.string().trim().optional(),
    head_sha: z.string().trim().optional(),
    check_suite_id: z.number().int().optional(),
    exclude_pull_requests: z.boolean().optional(),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.listWorkflowRunsForWorkflow(input),
});

const getWorkflowRun = tool({
  description: "Get status, conclusion, and details for a GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    run_id: z.number().int().min(1),
    exclude_pull_requests: z.boolean().optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getWorkflowRun(input),
});

const getWorkflowRunJob = tool({
  description: "Get details and step statuses for a particular job in a GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    job_id: z.number().int().min(1),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.getWorkflowRunJob(input),
});

const downloadJobLogs = tool({
  description:
    "Download logs for a specific GitHub Actions job to investigate failures. Very long logs are trimmed to keep the end where errors appear.",
  inputSchema: z.object({
    owner,
    repo,
    job_id: z.number().int().min(1),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.downloadJobLogs(input),
});

const cancelWorkflowRun = tool({
  description: "Cancel a queued or in-progress GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    run_id: z.number().int().min(1),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.cancelWorkflowRun(input),
});

const rerunWorkflow = tool({
  description: "Rerun an entire GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    run_id: z.number().int().min(1),
    enable_debug_logging: z.boolean().optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.rerunWorkflow(input),
});

const rerunFailedJobs = tool({
  description: "Rerun only the failed jobs (and their dependents) from a GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    run_id: z.number().int().min(1),
    enable_debug_logging: z.boolean().optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.rerunFailedJobs(input),
});

const rerunJob = tool({
  description: "Rerun a specific job (and its dependents) from a GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    job_id: z.number().int().min(1),
    enable_debugger: z.boolean().optional(),
    enable_debug_logging: z.boolean().optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.rerunJob(input),
});

const listWorkflowRunArtifacts = tool({
  description: "List build or test artifacts generated by a GitHub Actions workflow run.",
  inputSchema: z.object({
    owner,
    repo,
    run_id: z.number().int().min(1),
    name: z.string().trim().optional().describe("Optional exact artifact name filter."),
    direction: z.enum(["asc", "desc"]).optional(),
    per_page: z.number().int().min(1).max(100).optional(),
    page: z.number().int().min(1).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.listWorkflowRunArtifacts(input),
});

const downloadArtifact = tool({
  description: "Download a GitHub Actions workflow artifact (ZIP) and return its download link and metadata.",
  inputSchema: z.object({
    owner,
    repo,
    artifact_id: z.number().int().min(1),
    archive_format: z.enum(["zip"]).optional(),
  }),
  contextSchema: githubAccessSchema,
  execute: (input, { context }) => context.downloadArtifact(input),
});

/** Only offered while the user has their GitHub account connected. */
export const githubTools = {
  github_find_repositories: findRepositories,
  github_list_repositories: listRepositories,
  github_get_repository: getRepository,
  github_get_repository_readme: getRepositoryReadme,
  github_get_repository_content: getRepositoryContent,
  github_get_tree: getTree,
  github_create_or_update_file: createOrUpdateFile,
  github_list_commits: listCommits,
  github_get_commit: getCommit,
  github_create_issue: createIssue,
  github_get_issue: getIssue,
  github_update_issue: updateIssue,
  github_create_issue_comment: createIssueComment,
  github_list_pull_requests: listPullRequests,
  github_get_pull_request: getPullRequest,
  github_create_pull_request: createPullRequest,
  github_create_pull_request_review: createPullRequestReview,
  github_merge_pull_request: mergePullRequest,
  github_dispatch_workflow: dispatchWorkflow,
  github_list_workflow_runs: listWorkflowRuns,
  github_list_workflow_runs_for_workflow: listWorkflowRunsForWorkflow,
  github_get_workflow_run: getWorkflowRun,
  github_get_workflow_run_job: getWorkflowRunJob,
  github_download_job_logs: downloadJobLogs,
  github_cancel_workflow_run: cancelWorkflowRun,
  github_rerun_workflow: rerunWorkflow,
  github_rerun_failed_jobs: rerunFailedJobs,
  github_rerun_job: rerunJob,
  github_list_workflow_run_artifacts: listWorkflowRunArtifacts,
  github_download_artifact: downloadArtifact,
};
