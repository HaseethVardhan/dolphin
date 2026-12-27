import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { linkedinAccessSchema } from "./linkedin-access.ts";

const LONGEST_SUBJECT = 60;

const fileUploadable = z.object({
  name: z.string().trim().min(1).describe("Filename used when uploading (e.g. `photo.jpg`, `deck.pdf`)."),
  s3key: z
    .string()
    .trim()
    .min(1)
    .describe("S3/R2 key returned from a prior download/upload step, or a base64 `data:` URL when supported."),
  mimetype: z.string().trim().min(1).describe("MIME type of the file (e.g. `image/jpeg`, `video/mp4`, `application/pdf`)."),
});

const httpUrl = z
  .url({ protocol: /^https?$/ })
  .refine((value) => /^https?:\/\//i.test(value), "Must be an HTTP or HTTPS URL.");

const authorUrn = z
  .string()
  .trim()
  .regex(/^urn:li:(person|organization):[A-Za-z0-9_-]+$/)
  .describe(
    "Author URN: `urn:li:person:<id>` (from `linkedin_get_my_info`) or `urn:li:organization:<id>` (from `linkedin_get_company_info`).",
  );

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
}

export function linkedinCommentaryOf(input: Record<string, unknown>): string | null {
  return clean(input.commentary) ?? clean(input.title);
}

export function linkedinArticleTitleOf(input: Record<string, unknown>): string | null {
  const specific = input.specificContent as Record<string, unknown> | undefined;
  const shareContent = specific?.["com.linkedin.ugc.ShareContent"] as Record<string, unknown> | undefined;
  const media = Array.isArray(shareContent?.media) ? (shareContent.media[0] as Record<string, unknown> | undefined) : undefined;
  const title = media?.title as Record<string, unknown> | undefined;
  const commentary = shareContent?.shareCommentary as Record<string, unknown> | undefined;
  return clean(title?.text) ?? clean(media?.originalUrl) ?? clean(commentary?.text);
}

export function linkedinSubjectOf(...keys: string[]) {
  return (input: Record<string, unknown>): string | null => {
    for (const key of keys) {
      const value = clean(input[key]);
      if (value) return value;
    }
    return null;
  };
}

export function linkedinFileNameOf(input: Record<string, unknown>): string | null {
  const file = input.file as Record<string, unknown> | undefined;
  return clean(file?.name) ?? clean(input.video_url) ?? clean(input.document_url);
}

const whoAmI = tool({
  description: "Return the identity (name, email, sub) of the connected LinkedIn account.",
  inputSchema: z.object({}),
  contextSchema: linkedinAccessSchema,
  execute: (_input, { context }) => context.whoAmI(),
});

const getMyInfo = tool({
  description:
    "Retrieve the authenticated LinkedIn user's profile information, including their member `id` (used as `urn:li:person:<id>`), name, headline, and profile picture.",
  inputSchema: z.object({}),
  contextSchema: linkedinAccessSchema,
  execute: (_input, { context }) => context.getMyInfo(),
});

const getPerson = tool({
  description: "Retrieve another LinkedIn member's profile information by their `person_id`, where permitted.",
  inputSchema: z.object({
    person_id: z.string().trim().min(1).describe("The unique LinkedIn member ID (app-scoped)."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.getPerson(input),
});

const getCompanyInfo = tool({
  description:
    "Retrieve details for the first organization in a page of ACLs where the authenticated user holds the specified role and approval state. Returns an error if no matching organization is found. Use the returned organization URN for org posts and stats.",
  inputSchema: z.object({
    role: z.enum(["ADMINISTRATOR", "DIRECT_SPONSORED_CONTENT_POSTER"]).optional(),
    count: z.number().int().min(1).max(100).optional(),
    start: z.number().int().min(0).optional(),
    state: z.enum(["APPROVED", "REQUESTED"]).optional(),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.getCompanyInfo(input),
});

const createPost = tool({
  description:
    "Publish a text-based LinkedIn post (optionally with up to 20 uploaded images, a reshare parent, group container, or CTA) as the authenticated member or a managed organization. Call `linkedin_get_my_info` (or `linkedin_get_company_info`) first if you do not already know the author URN.",
  inputSchema: z.object({
    author: authorUrn,
    commentary: z.string().min(1).max(3000).describe("Main post text (supports plain text and @-mentions)."),
    images: z.array(fileUploadable).max(20).optional(),
    container: z
      .string()
      .trim()
      .regex(/^urn:li:[a-zA-Z]+:[A-Za-z0-9_-]+$/)
      .optional()
      .describe("Optional container entity URN, e.g. `urn:li:group:123456`."),
    visibility: z.enum(["PUBLIC", "CONNECTIONS", "LOGGED_IN", "CONTAINER"]).optional(),
    distribution: z
      .object({
        feedDistribution: z.enum(["MAIN_FEED", "NONE"]).optional(),
        thirdPartyDistributionChannels: z.array(z.string()).optional(),
        targetEntities: z
          .array(
            z.object({
              degrees: z.array(z.string()).optional(),
              locations: z.array(z.string()).optional(),
              industries: z.array(z.string()).optional(),
              seniorities: z.array(z.string()).optional(),
              geoLocations: z.array(z.string()).optional(),
              jobFunctions: z.array(z.string()).optional(),
              fieldsOfStudy: z.array(z.string()).optional(),
              organizations: z.array(z.string()).optional(),
              interfaceLocales: z
                .array(
                  z.object({
                    country: z.string().length(2),
                    language: z.string().length(2),
                  }),
                )
                .optional(),
              staffCountRanges: z
                .array(
                  z.enum([
                    "SIZE_1",
                    "SIZE_2_TO_10",
                    "SIZE_11_TO_50",
                    "SIZE_51_TO_200",
                    "SIZE_201_TO_500",
                    "SIZE_501_TO_1000",
                    "SIZE_1001_TO_5000",
                    "SIZE_5001_TO_10000",
                    "SIZE_10001_OR_MORE",
                  ]),
                )
                .optional(),
            }),
          )
          .optional(),
      })
      .optional(),
    lifecycleState: z
      .enum(["PUBLISHED", "DRAFT", "PUBLISH_REQUESTED"])
      .optional()
      .describe("Defaults to `PUBLISHED`."),
    reshareContext: z.object({ parent: z.string().trim().min(1) }).optional(),
    contentLandingPage: z.string().max(8192).optional(),
    contentCallToActionLabel: z
      .enum([
        "APPLY",
        "DOWNLOAD",
        "VIEW_QUOTE",
        "LEARN_MORE",
        "SIGN_UP",
        "SUBSCRIBE",
        "REGISTER",
        "JOIN",
        "ATTEND",
        "REQUEST_DEMO",
        "SEE_MORE",
        "BUY_NOW",
        "SHOP_NOW",
      ])
      .optional(),
    isReshareDisabledByAuthor: z.boolean().optional(),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.createPost(input),
});

const createArticleShare = tool({
  description:
    "Share an article or external URL on LinkedIn via the UGC Posts API, with optional commentary, title, description, and visibility.",
  inputSchema: z.object({
    author: authorUrn,
    visibility: z.object({
      "com.linkedin.ugc.MemberNetworkVisibility": z.enum(["PUBLIC", "CONNECTIONS", "LOGGED_IN"]),
    }),
    lifecycleState: z.enum(["PUBLISHED", "DRAFT"]).optional(),
    specificContent: z.object({
      "com.linkedin.ugc.ShareContent": z.object({
        shareCommentary: z.object({ text: z.string() }).catchall(z.string()),
        shareMediaCategory: z.enum(["ARTICLE", "NONE"]),
        media: z
          .array(
            z.object({
              originalUrl: httpUrl.describe("Valid HTTP or HTTPS URL to share."),
              status: z.string().optional().describe("Use `READY` for URL shares."),
              title: z.object({ text: z.string() }).optional(),
              description: z.object({ text: z.string() }).optional(),
            }),
          )
          .min(1)
          .max(1),
      }),
    }),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.createArticleShare(input),
});

const createVideoPost = tool({
  description:
    "Publish an already-uploaded LinkedIn video (`urn:li:video:<id>`) as a personal native video post.",
  inputSchema: z.object({
    video_urn: z
      .string()
      .trim()
      .regex(/^urn:li:video:[A-Za-z0-9_-]+$/)
      .describe("URN of the uploaded video returned by `linkedin_upload_video`."),
    commentary: z.string().min(1).max(3000).describe("Post text accompanying the video."),
    title: z.string().max(400).optional(),
    visibility: z.enum(["PUBLIC", "CONNECTIONS", "LOGGED_IN"]).optional(),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.createVideoPost(input),
});

const uploadImage = tool({
  description:
    "Upload a JPG, JPEG, PNG, or GIF image owned by the authenticated LinkedIn member (without creating a post). Returns the image URN for later use.",
  inputSchema: z.object({ file: fileUploadable }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.uploadImage(input),
});

const uploadVideo = tool({
  description:
    "Upload an MP4 video for a native LinkedIn post and wait until it is ready. Provide either `file` or `video_url`, but not both.",
  inputSchema: z.object({
    file: fileUploadable.optional(),
    video_url: httpUrl.max(2083).optional().describe("Public HTTP or HTTPS URL of an MP4 video."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.uploadVideo(input),
});

const uploadDocument = tool({
  description:
    "Upload a PDF, DOC, DOCX, PPT, or PPTX document owned by the authenticated LinkedIn member and wait until it is available. Provide either `file` or `document_url`, but not both.",
  inputSchema: z.object({
    file: fileUploadable.optional(),
    document_url: httpUrl
      .max(2083)
      .optional()
      .describe("Public HTTP or HTTPS URL of a PDF, DOC, DOCX, PPT, or PPTX document."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.uploadDocument(input),
});

const createComment = tool({
  description:
    "Create a first-level or nested comment on a LinkedIn share, UGC post, or parent comment. Activity URNs (`urn:li:activity:...`) are not supported; use `urn:li:share:<id>` or `urn:li:ugcPost:<id>`.",
  inputSchema: z.object({
    actor: authorUrn,
    target_urn: z
      .string()
      .trim()
      .min(1)
      .describe("Share, UGC post, or parent comment URN where the comment is created."),
    object: z
      .string()
      .trim()
      .min(1)
      .describe("Root `urn:li:share:<id>` or `urn:li:ugcPost:<id>` containing the comment."),
    message: z.object({
      text: z.string().min(1).max(1250),
      attributes: z
        .array(
          z.object({
            start: z.number().int().min(0),
            length: z.number().int().min(1),
            value: z.record(z.string(), z.string()),
          }),
        )
        .optional(),
    }),
    content: z.array(z.object({ urn: z.string().trim().min(1) })).optional(),
    parent_comment: z.string().trim().optional().describe("Parent comment URN for nested replies."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.createComment(input),
});

const deleteComment = tool({
  description:
    "Permanently delete a LinkedIn comment (irreversible). Pass `actor` only when deleting on behalf of an organization.",
  inputSchema: z.object({
    entity_urn: z.string().trim().min(1).describe("URN of the post containing the comment."),
    comment_id: z.string().trim().min(1).describe("Unique identifier of the comment to delete."),
    actor: z.string().trim().optional().describe("Organization URN (`urn:li:organization:<id>`) for org comments."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.deleteComment(input),
});

const deletePost = tool({
  description: "Delete a LinkedIn post (share) by its numeric share ID or `urn:li:share:<id>` URN.",
  inputSchema: z.object({
    share_id: z.string().trim().min(1).describe("Numeric share ID or `urn:li:share:<id>` URN."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.deletePost(input),
});

const getPostContent = tool({
  description: "Retrieve detailed content (text, images, videos, metadata) of a LinkedIn post by its post URN.",
  inputSchema: z.object({
    post_id: z
      .string()
      .trim()
      .min(1)
      .describe("Post URN in format `urn:li:ugcPost:<id>` or `urn:li:share:<id>`."),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.getPostContent(input),
});

const listReactions = tool({
  description: "View reactions (likes, celebrations, etc.) on a LinkedIn share, post, activity, or comment.",
  inputSchema: z.object({
    entity: z
      .string()
      .trim()
      .min(1)
      .describe("Unencoded URN of the entity (share, ugcPost, activity, or comment)."),
    sort: z.enum(["CHRONOLOGICAL", "REVERSE_CHRONOLOGICAL", "RELEVANCE"]).optional(),
    count: z.number().int().min(1).max(100).optional(),
    start: z.number().int().min(0).optional(),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.listReactions(input),
});

const getShareStats = tool({
  description:
    "Retrieve share/post performance statistics (impressions, clicks, likes, comments, shares) for a LinkedIn organization.",
  inputSchema: z.object({
    organizational_entity: z
      .string()
      .trim()
      .min(1)
      .describe("Organization URN (`urn:li:organization:<id>`)."),
    time_intervals: z
      .string()
      .trim()
      .optional()
      .describe(
        "Optional RestLi 2.0 filter, e.g. `(timeRange:(start:1634018799000,end:1634623599000),timeGranularityType:DAY)`.",
      ),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.getShareStats(input),
});

const getNetworkSize = tool({
  description: "Retrieve the follower count for a LinkedIn organization by its numeric organization ID.",
  inputSchema: z.object({
    organization_id: z
      .string()
      .trim()
      .regex(/^[0-9]+$/)
      .describe("Numeric organization ID (e.g. `3803` from `urn:li:organization:3803`)."),
    edge_type: z.enum(["COMPANY_FOLLOWED_BY_MEMBER"]).optional(),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.getNetworkSize(input),
});

const getOrgPageStats = tool({
  description:
    "Retrieve page statistics (views, clicks, demographics) for a LinkedIn organization page. Omit time range fields for lifetime stats.",
  inputSchema: z.object({
    organization: z.string().trim().min(1).describe("Organization URN (`urn:li:organization:<id>`)."),
    timeRangeStart: z.number().int().optional().describe("Exclusive start timestamp in ms since epoch."),
    timeRangeEnd: z.number().int().optional().describe("Inclusive end timestamp in ms since epoch."),
    timeGranularityType: z.enum(["DAY", "MONTH"]).optional(),
  }),
  contextSchema: linkedinAccessSchema,
  execute: (input, { context }) => context.getOrgPageStats(input),
});

/** Only offered while the user has their LinkedIn account connected. */
export const linkedinTools = {
  linkedin_who_am_i: whoAmI,
  linkedin_get_my_info: getMyInfo,
  linkedin_get_person: getPerson,
  linkedin_get_company_info: getCompanyInfo,
  linkedin_create_post: createPost,
  linkedin_create_article_share: createArticleShare,
  linkedin_create_video_post: createVideoPost,
  linkedin_upload_image: uploadImage,
  linkedin_upload_video: uploadVideo,
  linkedin_upload_document: uploadDocument,
  linkedin_create_comment: createComment,
  linkedin_delete_comment: deleteComment,
  linkedin_delete_post: deletePost,
  linkedin_get_post_content: getPostContent,
  linkedin_list_reactions: listReactions,
  linkedin_get_share_stats: getShareStats,
  linkedin_get_network_size: getNetworkSize,
  linkedin_get_org_page_stats: getOrgPageStats,
};
