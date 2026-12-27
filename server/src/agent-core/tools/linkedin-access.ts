import { z } from "zod";

/** The LinkedIn account of the user, for one reply. What the tools give the model is what these return. */
export type LinkedinAccess = {
  /** The LinkedIn name, email, or fallback label shown to the model. */
  account: string;
  whoAmI: () => Promise<unknown>;
  getMyInfo: () => Promise<unknown>;
  getPerson: (input: Record<string, unknown>) => Promise<unknown>;
  getCompanyInfo: (input: Record<string, unknown>) => Promise<unknown>;
  createPost: (input: Record<string, unknown>) => Promise<unknown>;
  createArticleShare: (input: Record<string, unknown>) => Promise<unknown>;
  createVideoPost: (input: Record<string, unknown>) => Promise<unknown>;
  uploadImage: (input: Record<string, unknown>) => Promise<unknown>;
  uploadVideo: (input: Record<string, unknown>) => Promise<unknown>;
  uploadDocument: (input: Record<string, unknown>) => Promise<unknown>;
  createComment: (input: Record<string, unknown>) => Promise<unknown>;
  deleteComment: (input: Record<string, unknown>) => Promise<unknown>;
  deletePost: (input: Record<string, unknown>) => Promise<unknown>;
  getPostContent: (input: Record<string, unknown>) => Promise<unknown>;
  listReactions: (input: Record<string, unknown>) => Promise<unknown>;
  getShareStats: (input: Record<string, unknown>) => Promise<unknown>;
  getNetworkSize: (input: Record<string, unknown>) => Promise<unknown>;
  getOrgPageStats: (input: Record<string, unknown>) => Promise<unknown>;
};

export const linkedinAccessSchema = z.custom<LinkedinAccess>();
