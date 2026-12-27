import { Inject, Injectable } from "@nestjs/common";

import { ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:linkedin`, which compares every call below with what Composio says of it.
 */
export const LINKEDIN_VERSION = "20261210_00";

/** All 18 LinkedIn operations offered to Dolphin. */
export const LINKEDIN_TOOLS = {
  LINKEDIN_WHO_AM_I: [],
  LINKEDIN_GET_MY_INFO: [],
  LINKEDIN_GET_PERSON: ["person_id"],
  LINKEDIN_GET_COMPANY_INFO: ["role", "count", "start", "state"],
  LINKEDIN_CREATE_LINKED_IN_POST: [
    "author",
    "commentary",
    "images",
    "container",
    "visibility",
    "distribution",
    "lifecycleState",
    "reshareContext",
    "contentLandingPage",
    "contentCallToActionLabel",
    "isReshareDisabledByAuthor",
  ],
  LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE: ["author", "visibility", "lifecycleState", "specificContent"],
  LINKEDIN_CREATE_VIDEO_POST: ["video_urn", "commentary", "title", "visibility"],
  LINKEDIN_UPLOAD_IMAGE: ["file"],
  LINKEDIN_UPLOAD_VIDEO: ["file", "video_url"],
  LINKEDIN_UPLOAD_DOCUMENT: ["file", "document_url"],
  LINKEDIN_CREATE_COMMENT_ON_POST: ["actor", "object", "target_urn", "message", "content", "parent_comment"],
  LINKEDIN_DELETE_COMMENT: ["actor", "comment_id", "entity_urn"],
  LINKEDIN_DELETE_LINKED_IN_POST: ["share_id"],
  LINKEDIN_GET_POST_CONTENT: ["post_id"],
  LINKEDIN_LIST_REACTIONS: ["entity", "sort", "count", "start"],
  LINKEDIN_GET_SHARE_STATS: ["organizational_entity", "time_intervals"],
  LINKEDIN_GET_NETWORK_SIZE: ["organization_id", "edge_type"],
  LINKEDIN_GET_ORG_PAGE_STATS: ["organization", "timeRangeStart", "timeRangeEnd", "timeGranularityType"],
} as const satisfies Record<string, readonly string[]>;

export type LinkedinTool = keyof typeof LINKEDIN_TOOLS;

/** Whose LinkedIn account it is, with the id that Composio gave the account. */
export interface LinkedinAccount {
  userId: string;
  accountId: string;
}

/** LinkedIn as Composio offers it. Access tracking, audit logging, and idempotency live in `LinkedinService`. */
@Injectable()
export class LinkedinClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  async accountOf(account: LinkedinAccount): Promise<string> {
    const raw = await this.composio.run({
      ...account,
      tool: "LINKEDIN_WHO_AM_I",
      version: LINKEDIN_VERSION,
      input: {},
      isWrite: false,
    });
    const record = raw as {
      display_name?: unknown;
      name?: unknown;
      email?: unknown;
      data?: { email?: unknown; name?: unknown; sub?: unknown } | null;
    } | null;
    const displayName = nonEmpty(record?.display_name);
    if (displayName) return displayName;
    const email = nonEmpty(record?.data?.email) ?? nonEmpty(record?.email);
    if (email) return email.toLowerCase();
    const name = nonEmpty(record?.data?.name) ?? nonEmpty(record?.name);
    if (name) return name;
    return "LinkedIn";
  }

  call<T extends LinkedinTool>(
    account: LinkedinAccount,
    tool: T,
    input: Record<string, unknown>,
    isWrite = false,
  ): Promise<unknown> {
    const allowed = new Set<string>(LINKEDIN_TOOLS[tool]);
    const cleaned = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== undefined && allowed.has(key)),
    );
    return this.composio.run({ ...account, tool, version: LINKEDIN_VERSION, input: cleaned, isWrite });
  }
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
