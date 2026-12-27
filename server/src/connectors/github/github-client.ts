import { Inject, Injectable } from "@nestjs/common";

import { ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:github`, which compares every call below with what Composio says of it.
 */
export const GITHUB_VERSION = "20261208_00";

/** All 30 GitHub operations offered to Dolphin. */
export const GITHUB_TOOLS = {
  GITHUB_FIND_REPOSITORIES: [
    "page",
    "sort",
    "order",
    "owner",
    "query",
    "topic",
    "archived",
    "language",
    "per_page",
    "max_stars",
    "min_forks",
    "min_stars",
    "fork_filter",
    "response_detail",
    "for_authenticated_user",
  ],
  GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: [
    "page",
    "sort",
    "type",
    "since",
    "before",
    "per_page",
    "direction",
    "visibility",
    "affiliation",
  ],
  GITHUB_GET_A_REPOSITORY: ["owner", "repo"],
  GITHUB_GET_A_REPOSITORY_README: ["owner", "repo", "ref"],
  GITHUB_GET_REPOSITORY_CONTENT: ["owner", "repo", "path", "ref"],
  GITHUB_GET_A_TREE: ["owner", "repo", "tree_sha", "recursive"],
  GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS: [
    "owner",
    "repo",
    "path",
    "message",
    "content",
    "sha",
    "branch",
    "author__name",
    "author__email",
    "author__date",
    "committer__name",
    "committer__email",
    "committer__date",
  ],
  GITHUB_LIST_COMMITS: ["owner", "repo", "sha", "path", "author", "committer", "since", "until", "per_page", "page"],
  GITHUB_GET_A_COMMIT: ["owner", "repo", "ref", "per_page", "page"],
  GITHUB_CREATE_AN_ISSUE: [
    "owner",
    "repo",
    "title",
    "body",
    "type",
    "labels",
    "status",
    "assignee",
    "assignees",
    "milestone",
    "parent_issue_id",
    "issue_field_values",
  ],
  GITHUB_GET_AN_ISSUE: ["owner", "repo", "issue_number"],
  GITHUB_UPDATE_AN_ISSUE: [
    "owner",
    "repo",
    "issue_number",
    "title",
    "body",
    "type",
    "state",
    "state_reason",
    "labels",
    "status",
    "assignee",
    "assignees",
    "milestone",
    "duplicate_issue_id",
    "issue_field_values",
  ],
  GITHUB_CREATE_AN_ISSUE_COMMENT: ["owner", "repo", "issue_number", "body"],
  GITHUB_LIST_PULL_REQUESTS: ["owner", "repo", "state", "head", "base", "sort", "direction", "per_page", "page"],
  GITHUB_GET_A_PULL_REQUEST: ["owner", "repo", "pull_number"],
  GITHUB_CREATE_A_PULL_REQUEST: [
    "owner",
    "repo",
    "title",
    "body",
    "head",
    "base",
    "head_repo",
    "draft",
    "issue",
    "maintainer_can_modify",
  ],
  GITHUB_CREATE_A_REVIEW_FOR_A_PULL_REQUEST: ["owner", "repo", "pull_number", "commit_id", "body", "event", "comments"],
  GITHUB_MERGE_A_PULL_REQUEST: ["owner", "repo", "pull_number", "commit_title", "commit_message", "sha", "merge_method"],
  GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT: ["owner", "repo", "workflow_id", "ref", "inputs"],
  GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY: [
    "owner",
    "repo",
    "actor",
    "branch",
    "event",
    "status",
    "created",
    "head_sha",
    "per_page",
    "page",
    "check_suite_id",
    "exclude_pull_requests",
  ],
  GITHUB_LIST_WORKFLOW_RUNS_FOR_A_WORKFLOW: [
    "owner",
    "repo",
    "workflow_id",
    "actor",
    "branch",
    "event",
    "status",
    "created",
    "head_sha",
    "per_page",
    "page",
    "check_suite_id",
    "exclude_pull_requests",
  ],
  GITHUB_GET_A_WORKFLOW_RUN: ["owner", "repo", "run_id", "exclude_pull_requests"],
  GITHUB_GET_WORKFLOW_RUN_JOB: ["owner", "repo", "job_id"],
  GITHUB_DOWNLOAD_JOB_LOGS_FOR_A_WORKFLOW_RUN: ["owner", "repo", "job_id"],
  GITHUB_CANCEL_WORKFLOW_RUN: ["owner", "repo", "run_id"],
  GITHUB_RE_RUN_A_WORKFLOW: ["owner", "repo", "run_id", "enable_debug_logging"],
  GITHUB_RE_RUN_FAILED_JOBS_FROM_A_WORKFLOW_RUN: ["owner", "repo", "run_id", "enable_debug_logging"],
  GITHUB_RE_RUN_A_JOB_FROM_A_WORKFLOW_RUN: ["owner", "repo", "job_id", "enable_debugger", "enable_debug_logging"],
  GITHUB_LIST_WORKFLOW_RUN_ARTIFACTS: ["owner", "repo", "run_id", "name", "per_page", "page", "direction"],
  GITHUB_DOWNLOAD_AN_ARTIFACT: ["owner", "repo", "artifact_id", "archive_format"],
} as const satisfies Record<string, readonly string[]>;

/** Includes the account-lookup tool verified by `npm run check:github`. */
export const GITHUB_CHECK_TOOLS = {
  ...GITHUB_TOOLS,
  GITHUB_GET_THE_AUTHENTICATED_USER: [],
} as const satisfies Record<string, readonly string[]>;

export type GithubTool = keyof typeof GITHUB_TOOLS;

/** Whose GitHub account it is, with the id that Composio gave the account. */
export interface GithubAccount {
  userId: string;
  accountId: string;
}

/** GitHub as Composio offers it. Access tracking, audit logging, and idempotency live in `GithubService`. */
@Injectable()
export class GithubClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  async accountOf(account: GithubAccount): Promise<string> {
    const data = await this.composio.run({
      ...account,
      tool: "GITHUB_GET_THE_AUTHENTICATED_USER",
      version: GITHUB_VERSION,
      input: {},
      isWrite: false,
    });
    const record = data as { login?: unknown; email?: unknown; name?: unknown } | null;
    if (typeof record?.login === "string" && record.login.trim()) return record.login.trim();
    if (typeof record?.email === "string" && record.email.trim()) return record.email.trim().toLowerCase();
    if (typeof record?.name === "string" && record.name.trim()) return record.name.trim();
    return "GitHub";
  }

  call<T extends GithubTool>(
    account: GithubAccount,
    tool: T,
    input: Record<string, unknown>,
    isWrite = false,
  ): Promise<unknown> {
    const allowed = new Set<string>(GITHUB_TOOLS[tool]);
    const cleaned = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== undefined && allowed.has(key)),
    );
    return this.composio.run({ ...account, tool, version: GITHUB_VERSION, input: cleaned, isWrite });
  }
}
