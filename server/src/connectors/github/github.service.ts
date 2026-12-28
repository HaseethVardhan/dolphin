import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";

import type { GithubAccess } from "../../agent-core/tools/github-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { parseResponse } from "../workspace-helpers.ts";
import { ConnectorError } from "../connector-error.ts";
import { accountOf, type ReplyInfo } from "../reply-info.ts";
import { createWorkspaceRunner } from "../workspace-runner.ts";
import { GithubClient, type GithubTool } from "./github-client.ts";
import { firstShaIn, hasBranch, noSuchBranch, plainContentOf } from "./github-content.ts";

const MAX_CONTENT_CHARS = 16_000;
const MAX_LOG_CHARS = 16_000;

const artifactResponseSchema = z
  .object({
    artifact_name: z.string().nullish().transform((v) => v ?? undefined),
    size_bytes: z.number().int().nullish().transform((v) => v ?? undefined),
    artifact_file: z
      .object({
        name: z.string().min(1),
        mimetype: z.string().min(1),
        s3url: z.string().url(),
      })
      .loose(),
  })
  .loose();

/** What Dolphin may do in the GitHub account of a user. Whether the user has to agree first is decided before it gets here. */
@Injectable()
export class GithubService {
  private readonly logger = new Logger(GithubService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(GithubClient) private readonly github: GithubClient,
  ) {}

  open(row: ConnectionRow, info: ReplyInfo): GithubAccess {
    const account = accountOf(row, info);
    const { use, read, write, createOnce } = createWorkspaceRunner({
      connectorId: "github",
      serviceName: "GitHub",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });

    const r = (tool: GithubTool, input: Record<string, unknown>) =>
      read(() => this.github.call(account, tool, input, false));
    const w = (action: string, tool: GithubTool, input: Record<string, unknown>, targetKeys: string[]) =>
      write(action, repoTargets(input, targetKeys), () => this.github.call(account, tool, input, true));
    const c = (action: string, tool: GithubTool, input: Record<string, unknown>, ...keys: string[]) =>
      createOnce(action, input, keys, () => this.github.call(account, tool, input, true));
    const pins = info.approval?.pins;

    /** GitHub would put a commit for a branch that is not there on the main one, and nobody would hear of it. */
    const requireBranch = async ({ owner, repo, branch, isNewBranch }: Record<string, unknown>) => {
      if (typeof branch !== "string" || !branch) return;
      const list = (query: Record<string, unknown>) => this.github.call(account, "GITHUB_LIST_COMMITS", query);
      if (await hasBranch(list, { owner, repo, branch })) return;
      if (isNewBranch !== true) throw noSuchBranch(branch);
      const sha = firstShaIn(await list({ owner, repo, per_page: 1 }));
      if (!sha) throw new ConnectorError("unavailable", "The branch could not be made, so nothing was committed.");
      await this.github.call(account, "GITHUB_CREATE_A_REFERENCE", { owner, repo, ref: `refs/heads/${branch}`, sha }, true);
    };

    return {
      account: row.externalAccount,
      findRepositories: (input) => r("GITHUB_FIND_REPOSITORIES", input),
      listRepositories: (input) => r("GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER", input),
      getRepository: (input) => r("GITHUB_GET_A_REPOSITORY", input),
      getRepositoryReadme: (input) =>
        read(async () => decodeGithubFile(await this.github.call(account, "GITHUB_GET_A_REPOSITORY_README", input))),
      getRepositoryContent: (input) =>
        read(async () => decodeGithubFile(await this.github.call(account, "GITHUB_GET_REPOSITORY_CONTENT", input))),
      getTree: (input) => r("GITHUB_GET_A_TREE", input),
      createOrUpdateFile: (input) =>
        write("create_or_update_file", repoTargets(input, ["path", "branch"]), async () => {
          await requireBranch(input);
          // Composio guesses whether it is Base64 already, and this leaves nothing to guess.
          const content = Buffer.from(plainContentOf(String(input.content ?? ""))).toString("base64");
          return this.github.call(account, "GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS", { ...input, content }, true);
        }),
      listCommits: (input) => r("GITHUB_LIST_COMMITS", input),
      getCommit: (input) => r("GITHUB_GET_A_COMMIT", input),
      createIssue: (input) => c("create_issue", "GITHUB_CREATE_AN_ISSUE", input, "owner", "repo", "title"),
      getIssue: (input) => r("GITHUB_GET_AN_ISSUE", input),
      updateIssue: (input) => w("update_issue", "GITHUB_UPDATE_AN_ISSUE", input, ["issue_number"]),
      createIssueComment: (input) =>
        c("create_issue_comment", "GITHUB_CREATE_AN_ISSUE_COMMENT", input, "owner", "repo", "issue_number", "body"),
      listPullRequests: (input) => r("GITHUB_LIST_PULL_REQUESTS", input),
      getPullRequest: (input) => r("GITHUB_GET_A_PULL_REQUEST", input),
      createPullRequest: (input) =>
        c("create_pull_request", "GITHUB_CREATE_A_PULL_REQUEST", input, "owner", "repo", "head", "base"),
      createPullRequestReview: (input) =>
        c(
          "create_pull_request_review",
          "GITHUB_CREATE_A_REVIEW_FOR_A_PULL_REQUEST",
          { ...input, ...(pins?.sha && { commit_id: pins.sha }) },
          "owner",
          "repo",
          "pull_number",
          "event",
        ),
      // GitHub refuses when somebody has added to it since the user agreed.
      mergePullRequest: (input) => w("merge_pull_request", "GITHUB_MERGE_A_PULL_REQUEST", { ...input, ...(pins?.sha && { sha: pins.sha }) }, ["pull_number"]),
      dispatchWorkflow: (input) => {
        const normalized = normalizeDispatchInput(input);
        return c(
          "dispatch_workflow",
          "GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT",
          normalized,
          "owner",
          "repo",
          "workflow_id",
          "ref",
          "inputs",
        );
      },
      listWorkflowRuns: (input) => r("GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY", input),
      listWorkflowRunsForWorkflow: (input) => r("GITHUB_LIST_WORKFLOW_RUNS_FOR_A_WORKFLOW", input),
      getWorkflowRun: (input) => r("GITHUB_GET_A_WORKFLOW_RUN", input),
      getWorkflowRunJob: (input) => r("GITHUB_GET_WORKFLOW_RUN_JOB", input),
      downloadJobLogs: (input) =>
        read(async () => tailJobLogs(await this.github.call(account, "GITHUB_DOWNLOAD_JOB_LOGS_FOR_A_WORKFLOW_RUN", input))),
      cancelWorkflowRun: (input) => w("cancel_workflow_run", "GITHUB_CANCEL_WORKFLOW_RUN", input, ["run_id"]),
      rerunWorkflow: (input) => w("rerun_workflow", "GITHUB_RE_RUN_A_WORKFLOW", input, ["run_id"]),
      rerunFailedJobs: (input) => w("rerun_failed_jobs", "GITHUB_RE_RUN_FAILED_JOBS_FROM_A_WORKFLOW_RUN", input, ["run_id"]),
      rerunJob: (input) => w("rerun_job", "GITHUB_RE_RUN_A_JOB_FROM_A_WORKFLOW_RUN", input, ["job_id"]),
      listWorkflowRunArtifacts: (input) => r("GITHUB_LIST_WORKFLOW_RUN_ARTIFACTS", input),
      downloadArtifact: (input) =>
        use(async () => {
          const raw = await this.github.call(account, "GITHUB_DOWNLOAD_AN_ARTIFACT", input);
          const parsed = parseResponse("GitHub", artifactResponseSchema, raw);
          return {
            status: "downloaded",
            artifactName: parsed.artifact_name ?? parsed.artifact_file.name,
            ...(parsed.size_bytes !== undefined ? { sizeBytes: parsed.size_bytes } : {}),
            file: {
              name: parsed.artifact_file.name,
              mimeType: parsed.artifact_file.mimetype,
              url: parsed.artifact_file.s3url,
            },
          };
        }),
    };
  }
}

function repoTargets(input: Record<string, unknown>, extraKeys: string[]): string[] {
  const owner = typeof input.owner === "string" ? input.owner.trim() : "";
  const repo = typeof input.repo === "string" ? input.repo.trim() : "";
  const targets = owner && repo ? [`${owner}/${repo}`] : [];
  for (const key of extraKeys) {
    const value = input[key];
    if (typeof value === "string" && value.trim()) targets.push(value.trim());
    else if (typeof value === "number" && Number.isFinite(value)) targets.push(String(value));
  }
  return targets;
}

function normalizeDispatchInput(input: Record<string, unknown>): Record<string, unknown> {
  if (input.inputs && typeof input.inputs === "object" && !Array.isArray(input.inputs)) {
    return { ...input, inputs: JSON.stringify(input.inputs) };
  }
  return input;
}

/** Decodes Base64 text payloads returned by GitHub's README and contents APIs so the model can read them directly. */
function decodeGithubFile(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  // GITHUB_GET_REPOSITORY_CONTENT wraps the ContentItem (or directory array) inside `content`.
  if (typeof record.content === "object" && record.content !== null && !Array.isArray(record.content)) {
    return { ...record, content: decodeGithubFile(record.content) };
  }
  if (record.encoding !== "base64" || typeof record.content !== "string") return raw;
  const cleaned = record.content.replace(/\s+/g, "");
  const bytes = Buffer.from(cleaned, "base64");
  const isBinary = bytes.subarray(0, Math.min(bytes.length, 4096)).includes(0);
  if (isBinary) {
    return { ...record, encoding: "base64", content: `[binary content, ${bytes.length} bytes]` };
  }
  const decoded = bytes.toString("utf8");
  if (decoded.length <= MAX_CONTENT_CHARS) {
    return { ...record, encoding: "utf-8", content: decoded };
  }
  return {
    ...record,
    encoding: "utf-8",
    truncated: true,
    totalChars: decoded.length,
    content: decoded.slice(0, MAX_CONTENT_CHARS),
  };
}

/** Keeps the end of long CI job logs, where failures and stack traces normally appear. */
function tailJobLogs(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  if (typeof record.details !== "string") return raw;
  if (record.details.length <= MAX_LOG_CHARS) return record;
  return {
    ...record,
    truncated: true,
    totalChars: record.details.length,
    note: `Showing the last ${MAX_LOG_CHARS} of ${record.details.length} characters.`,
    details: record.details.slice(-MAX_LOG_CHARS),
  };
}
