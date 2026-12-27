import { z } from "zod";

/** The Google Drive of the user, for one reply. What the tools give the model is what these return. */
export type DriveAccess = {
  /** The account label shown to the model. */
  account: string;
  findFile: (input: Record<string, unknown>) => Promise<unknown>;
  findFolder: (input: Record<string, unknown>) => Promise<unknown>;
  getFileMetadata: (input: Record<string, unknown>) => Promise<unknown>;
  downloadFile: (input: Record<string, unknown>) => Promise<unknown>;
  exportWorkspaceFile: (input: Record<string, unknown>) => Promise<unknown>;
  createFile: (input: Record<string, unknown>) => Promise<unknown>;
  createFileFromText: (input: Record<string, unknown>) => Promise<unknown>;
  createFolder: (input: Record<string, unknown>) => Promise<unknown>;
  uploadFile: (input: Record<string, unknown>) => Promise<unknown>;
  copyFileAdvanced: (input: Record<string, unknown>) => Promise<unknown>;
  createShortcut: (input: Record<string, unknown>) => Promise<unknown>;
  moveFile: (input: Record<string, unknown>) => Promise<unknown>;
  updateFileMetadata: (input: Record<string, unknown>) => Promise<unknown>;
  trashFile: (input: Record<string, unknown>) => Promise<unknown>;
  untrashFile: (input: Record<string, unknown>) => Promise<unknown>;
  listPermissions: (input: Record<string, unknown>) => Promise<unknown>;
  createPermission: (input: Record<string, unknown>) => Promise<unknown>;
  updatePermission: (input: Record<string, unknown>) => Promise<unknown>;
  deletePermission: (input: Record<string, unknown>) => Promise<unknown>;
};

export const driveAccessSchema = z.custom<DriveAccess>();
