import { Inject, Injectable, Logger } from "@nestjs/common";

import type { LinkedinAccess } from "../../agent-core/tools/linkedin-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { accountOf, type ReplyInfo } from "../reply-info.ts";
import { createWorkspaceRunner, idsOf } from "../workspace-runner.ts";
import { LinkedinClient, type LinkedinTool } from "./linkedin-client.ts";

/** What Dolphin may do in the LinkedIn account of a user. Whether the user has to agree first is decided before it gets here. */
@Injectable()
export class LinkedinService {
  private readonly logger = new Logger(LinkedinService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(LinkedinClient) private readonly linkedin: LinkedinClient,
  ) {}

  open(row: ConnectionRow, info: ReplyInfo): LinkedinAccess {
    const account = accountOf(row, info);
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
      createOnce(action, input, keys, () => this.linkedin.call(account, tool, input, true));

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
        ),
      createVideoPost: (input) =>
        c("create_video_post", "LINKEDIN_CREATE_VIDEO_POST", input, "video_urn", "commentary", "title", "visibility"),
      uploadVideo: (input) => w("upload_video", "LINKEDIN_UPLOAD_VIDEO", input, ["video_url"]),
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
