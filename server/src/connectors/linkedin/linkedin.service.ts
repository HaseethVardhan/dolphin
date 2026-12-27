import { Inject, Injectable, Logger } from "@nestjs/common";

import type { LinkedinAccess } from "../../agent-core/tools/linkedin-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { ConnectorError } from "../connector-error.ts";
import { aboutKey, createWorkspaceRunner, idsOf, type WorkspaceReplyInfo } from "../workspace-runner.ts";
import { type LinkedinAccount, LinkedinClient, type LinkedinTool } from "./linkedin-client.ts";

/** What Dolphin may do in the LinkedIn account of a user. Executes directly when requested. */
@Injectable()
export class LinkedinService {
  private readonly logger = new Logger(LinkedinService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(LinkedinClient) private readonly linkedin: LinkedinClient,
  ) {}

  async connectionOf(userId: string): Promise<ConnectionRow | undefined> {
    const row = await this.connections.find(userId, "linkedin");
    return row?.status === "active" ? row : undefined;
  }

  open(row: ConnectionRow, info: WorkspaceReplyInfo): LinkedinAccess {
    const account: LinkedinAccount = { userId: row.userId, accountId: row.vendorConnectionId };
    const { read, write, createOnce } = createWorkspaceRunner({
      connectorId: "linkedin",
      serviceName: "LinkedIn",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });

    const r = (tool: LinkedinTool, input: Record<string, unknown> = {}) =>
      read(() => this.linkedin.call(account, tool, input, false));
    const w = (action: string, tool: LinkedinTool, input: Record<string, unknown>, targetKeys: string[]) =>
      write(action, idsOf(input, ...targetKeys), () => this.linkedin.call(account, tool, input, true));
    const c = (action: string, tool: LinkedinTool, input: Record<string, unknown>, ...keys: string[]) =>
      createOnce(action, aboutKey(input, ...keys), () => this.linkedin.call(account, tool, input, true));

    return {
      account: row.externalAccount,
      whoAmI: () => r("LINKEDIN_WHO_AM_I"),
      getMyInfo: () => r("LINKEDIN_GET_MY_INFO"),
      getPerson: (input) => r("LINKEDIN_GET_PERSON", input),
      getCompanyInfo: (input) => r("LINKEDIN_GET_COMPANY_INFO", input),
      createPost: (input) =>
        c(
          "create_post",
          "LINKEDIN_CREATE_LINKED_IN_POST",
          input,
          "author",
          "commentary",
          "visibility",
          "lifecycleState",
          "container",
          "images",
          "reshareContext",
        ),
      createArticleShare: (input) =>
        c(
          "create_article_share",
          "LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE",
          input,
          "author",
          "specificContent",
          "visibility",
          "lifecycleState",
        ),
      createVideoPost: (input) =>
        c("create_video_post", "LINKEDIN_CREATE_VIDEO_POST", input, "video_urn", "commentary", "title", "visibility"),
      uploadImage: (input) => w("upload_image", "LINKEDIN_UPLOAD_IMAGE", input, []),
      uploadVideo: (input) => {
        requireExactlyOneSource(input, "video_url", "Provide either `file` or `video_url`, not both (and not neither).");
        return w("upload_video", "LINKEDIN_UPLOAD_VIDEO", input, ["video_url"]);
      },
      uploadDocument: (input) => {
        requireExactlyOneSource(
          input,
          "document_url",
          "Provide either `file` or `document_url`, not both (and not neither).",
        );
        return w("upload_document", "LINKEDIN_UPLOAD_DOCUMENT", input, ["document_url"]);
      },
      createComment: (input) =>
        c(
          "create_comment",
          "LINKEDIN_CREATE_COMMENT_ON_POST",
          input,
          "actor",
          "target_urn",
          "object",
          "parent_comment",
          "message",
        ),
      deleteComment: (input) => w("delete_comment", "LINKEDIN_DELETE_COMMENT", input, ["entity_urn", "comment_id"]),
      deletePost: (input) => w("delete_post", "LINKEDIN_DELETE_LINKED_IN_POST", input, ["share_id"]),
      getPostContent: (input) => r("LINKEDIN_GET_POST_CONTENT", input),
      listReactions: (input) => r("LINKEDIN_LIST_REACTIONS", input),
      getShareStats: (input) => r("LINKEDIN_GET_SHARE_STATS", input),
      getNetworkSize: (input) => r("LINKEDIN_GET_NETWORK_SIZE", input),
      getOrgPageStats: (input) => r("LINKEDIN_GET_ORG_PAGE_STATS", input),
    };
  }
}

function requireExactlyOneSource(input: Record<string, unknown>, urlKey: string, message: string): void {
  const hasFile = input.file !== undefined && input.file !== null;
  const hasUrl = typeof input[urlKey] === "string" && input[urlKey].trim().length > 0;
  if (hasFile === hasUrl) throw new ConnectorError("invalid", message);
}
