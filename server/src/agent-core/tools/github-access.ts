import { z } from "zod";

/** The GitHub account of the user, for one reply. What the tools give the model is what these return. */
export type GithubAccess = {
  /** The GitHub username (or fallback label) shown to the model. */
  account: string;
  findRepositories: (input: Record<string, unknown>) => Promise<unknown>;
  listRepositories: (input: Record<string, unknown>) => Promise<unknown>;
  getRepository: (input: Record<string, unknown>) => Promise<unknown>;
  getRepositoryReadme: (input: Record<string, unknown>) => Promise<unknown>;
  getRepositoryContent: (input: Record<string, unknown>) => Promise<unknown>;
  getTree: (input: Record<string, unknown>) => Promise<unknown>;
  createOrUpdateFile: (input: Record<string, unknown>) => Promise<unknown>;
  listCommits: (input: Record<string, unknown>) => Promise<unknown>;
  getCommit: (input: Record<string, unknown>) => Promise<unknown>;
  createIssue: (input: Record<string, unknown>) => Promise<unknown>;
  getIssue: (input: Record<string, unknown>) => Promise<unknown>;
  updateIssue: (input: Record<string, unknown>) => Promise<unknown>;
  createIssueComment: (input: Record<string, unknown>) => Promise<unknown>;
  listPullRequests: (input: Record<string, unknown>) => Promise<unknown>;
  getPullRequest: (input: Record<string, unknown>) => Promise<unknown>;
  createPullRequest: (input: Record<string, unknown>) => Promise<unknown>;
  createPullRequestReview: (input: Record<string, unknown>) => Promise<unknown>;
  mergePullRequest: (input: Record<string, unknown>) => Promise<unknown>;
  dispatchWorkflow: (input: Record<string, unknown>) => Promise<unknown>;
  listWorkflowRuns: (input: Record<string, unknown>) => Promise<unknown>;
  listWorkflowRunsForWorkflow: (input: Record<string, unknown>) => Promise<unknown>;
  getWorkflowRun: (input: Record<string, unknown>) => Promise<unknown>;
  getWorkflowRunJob: (input: Record<string, unknown>) => Promise<unknown>;
  downloadJobLogs: (input: Record<string, unknown>) => Promise<unknown>;
  cancelWorkflowRun: (input: Record<string, unknown>) => Promise<unknown>;
  rerunWorkflow: (input: Record<string, unknown>) => Promise<unknown>;
  rerunFailedJobs: (input: Record<string, unknown>) => Promise<unknown>;
  rerunJob: (input: Record<string, unknown>) => Promise<unknown>;
  listWorkflowRunArtifacts: (input: Record<string, unknown>) => Promise<unknown>;
  downloadArtifact: (input: Record<string, unknown>) => Promise<unknown>;
};

export const githubAccessSchema = z.custom<GithubAccess>();
