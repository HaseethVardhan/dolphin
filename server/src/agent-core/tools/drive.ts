import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { driveAccessSchema } from "./drive-access.ts";

const LONGEST_SUBJECT = 60;

export function driveSubjectOf(key: string) {
  return (input: Record<string, unknown>): string | null => {
    const value = input[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
  };
}

/** Longer than any id of Google. */
const id = z.string().trim().min(1).max(200);
const fileId = id.describe("The ID of the file or folder, from `drive_find_file` or `drive_find_folder`.");
const folderId = id.describe("The ID of the folder, not its name.");
const name = z.string().trim().min(1).max(300);
const pageToken = z.string().max(2_000).optional().describe("The nextPageToken of the page before, to go on from there.");
const pageSize = z.number().int().min(1).max(100).optional();
const fields = z.string().max(500).optional().describe("Only these fields of the answer, such as `id,name,mimeType,modifiedTime`.");

const findFile = tool({
  description:
    "Search files and folders in the user's Google Drive by name, content, type, owner or date. Gives their IDs, names and types.",
  inputSchema: z.object({
    q: z
      .string()
      .max(2_000)
      .optional()
      .describe(
        "Plain words search names and contents. Or a Drive query, such as `name contains 'budget' and mimeType = 'application/pdf' and modifiedTime > '2026-12-01T00:00:00' and trashed = false`. There are no wildcards.",
      ),
    folder_id: id.optional().describe("Only look in this folder. `root` is My Drive."),
    orderBy: z.string().max(100).optional().describe("Such as `modifiedTime desc` or `name`. Not together with a search for content."),
    corpora: z.enum(["user", "drive", "domain", "allDrives"]).optional().describe("Where to look. Everywhere when you leave it out."),
    driveId: id.optional().describe("The shared drive to look in, with `corpora` set to `drive`."),
    fields,
    pageSize,
    pageToken,
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.findFile(input),
});

const findFolder = tool({
  description: "Find folders in the user's Google Drive by name or parent folder. Gives their IDs.",
  inputSchema: z.object({
    name_contains: z.string().max(300).optional().describe("A part of the name, in small or capital letters."),
    name_exact: z.string().max(300).optional().describe("The whole name, with the same capital letters."),
    parent_folder_id: id.optional().describe("Only folders right inside this one."),
    full_text_contains: z.string().max(300).optional().describe("Words in the name or the description of the folder."),
    modified_after: z.string().max(40).optional().describe("RFC 3339 time, such as 2026-12-01T00:00:00Z."),
    starred: z.boolean().optional(),
    page_size: pageSize,
    page_token: pageToken,
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.findFolder(input),
});

const getFileMetadata = tool({
  description: "Get details of one Drive file or folder by its ID, such as its name, type, owner, size, folder and link.",
  inputSchema: z.object({ fileId, fields }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.getFileMetadata(input),
});

const downloadFile = tool({
  description: "Opens a file in Drive and gives you what is in it, in words: PDF, Word, Excel, PowerPoint, text and pictures, up to 20 MB. A long one is cut. For a Google document use `docs_get_document_plaintext` when you have it, or leave this to `drive_export_workspace_file`. It does not give the user a file.",
  inputSchema: z.object({
    fileId,
    mime_type: z
      .enum([
        "application/pdf",
        "text/plain",
        "text/markdown",
        "text/csv",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ])
      .optional()
      .describe("Only for Google documents, spreadsheets and slides: what to turn them into. PDF when you leave it out."),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.downloadFile(input),
});

const exportWorkspaceFile = tool({
  description: "Opens a Google document, spreadsheet, presentation or drawing and gives you what is in it, in words. Use text/markdown or text/plain for documents, text/csv for the first sheet, the XLSX type for all sheets, and application/pdf for presentations and drawings. It does not give the user a file: for that, send them the link of the file.",
  inputSchema: z.object({
    fileId,
    mimeType: z.enum([
      "application/pdf",
      "text/plain",
      "text/markdown",
      "text/csv",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "image/png",
      "image/jpeg",
    ]),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.exportWorkspaceFile(input),
});

const createFile = tool({
  description: "Create an empty Google document, spreadsheet, presentation, form or drawing in Drive. For a file with text in it use `drive_create_file_from_text`.",
  inputSchema: z.object({
    name,
    mimeType: z.enum([
      "application/vnd.google-apps.document",
      "application/vnd.google-apps.spreadsheet",
      "application/vnd.google-apps.presentation",
      "application/vnd.google-apps.form",
      "application/vnd.google-apps.drawing",
    ]),
    parents: z.array(id).max(1).optional().describe("The ID of the folder that it goes into."),
    description: z.string().max(2_000).optional(),
    starred: z.boolean().optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createFile(input),
});

const createFileFromText = tool({
  description: "Create a file in Drive from text that you write, such as a note, a CSV or a Google document.",
  inputSchema: z.object({
    file_name: name.describe("The name with its ending, such as `notes.txt`."),
    text_content: z.string().min(1).max(100_000).describe("The whole text of the file."),
    mime_type: z.string().max(200).optional().describe("The type that fits the text, such as `text/plain`, `text/csv` or `application/vnd.google-apps.document`."),
    parent_id: folderId.optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createFileFromText(input),
});

const createFolder = tool({
  description: "Create a folder in the user's Google Drive.",
  inputSchema: z.object({ name, parent_id: folderId.optional().describe("The ID of the folder that it goes into. My Drive when you leave it out.") }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createFolder(input),
});

const copyFileAdvanced = tool({
  description: "Copy a file in Drive, with another name or into another folder.",
  inputSchema: z.object({
    fileId,
    name: name.optional().describe("The name of the copy."),
    parents: z.array(id).max(1).optional().describe("The ID of the folder that the copy goes into."),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.copyFileAdvanced(input),
});

const createShortcut = tool({
  description: "Add a shortcut in My Drive that leads to a file or folder somewhere else.",
  inputSchema: z.object({ name, target_id: fileId }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createShortcut(input),
});

const moveFile = tool({
  description: "Move a file or folder in Drive to another folder. It leaves the folder where it is now.",
  inputSchema: z.object({ file_id: fileId, add_parents: folderId }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.moveFile(input),
});

const updateFileMetadata = tool({
  description: "Rename a file or folder in Drive, change its description, or star it.",
  inputSchema: z.object({
    fileId,
    title: name.optional().describe("The new name."),
    description: z.string().max(2_000).optional(),
    labels: z.object({ starred: z.boolean() }).optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.updateFileMetadata(input),
});

const trashFile = tool({
  description: "Delete a file or folder in Drive by moving it to the trash. `drive_untrash_file` brings it back.",
  inputSchema: z.object({ file_id: fileId }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.trashFile(input),
});

const untrashFile = tool({
  description: "Restore a file or folder from the trash of Drive.",
  inputSchema: z.object({ file_id: fileId }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.untrashFile(input),
});

const listPermissions = tool({
  description: "See who can open or edit a file or folder in Drive, with the ID of each permission.",
  inputSchema: z.object({
    fileId,
    fields: z.string().max(500).optional().describe("Such as `permissions(id,type,role,emailAddress,displayName)`."),
    pageSize,
    pageToken,
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.listPermissions(input),
});

const role = z.enum(["owner", "organizer", "fileOrganizer", "writer", "commenter", "reader"]).describe("`reader` can view, `commenter` can comment, `writer` can edit.");

const createPermission = tool({
  description: "Share a file or folder in Drive with a person, a group, everybody of a company, or anyone who has the link.",
  inputSchema: z.object({
    file_id: fileId,
    type: z.enum(["user", "group", "domain", "anyone"]).describe("`user` for a person. `anyone` makes it public for everyone who has the link."),
    role,
    email_address: z.email().optional().describe("The person or group. Needed for `user` and `group`."),
    domain: z.string().max(253).optional().describe("The company, such as example.com. Needed for `domain`."),
    email_message: z.string().max(2_000).optional().describe("Words in the mail that tells them."),
    send_notification_email: z.boolean().optional().describe("False when they should get no mail about it."),
    expiration_time: z.string().max(40).optional().describe("When it ends, as an RFC 3339 time. At most a year from now, and only for people and groups."),
    allow_file_discovery: z.boolean().optional().describe("True when it can also be found by searching. Only for `domain` and `anyone`."),
    transfer_ownership: z.boolean().optional().describe("True only to give the file away, with the role `owner`."),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createPermission(input),
});

const permissionId = id.describe("The ID of the permission, from `drive_list_permissions`.");

const updatePermission = tool({
  description: "Change what somebody can do with a shared file or folder in Drive, or until when.",
  inputSchema: z.object({
    fileId,
    permissionId,
    permission: z.object({
      role: role.optional(),
      expirationTime: z.string().max(40).optional().describe("When it ends, as an RFC 3339 time."),
    }),
    removeExpiration: z.boolean().optional().describe("True when it should no longer end."),
    transferOwnership: z.boolean().optional().describe("True only to give the file away, with the role `owner`."),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.updatePermission(input),
});

const deletePermission = tool({
  description: "Stop sharing a file or folder in Drive with somebody. When anyone with the link can open it, that is a permission of its own.",
  inputSchema: z.object({ file_id: fileId, permission_id: permissionId }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.deletePermission(input),
});

/** Only offered while the user has their Google Drive connected. */
export const driveTools = {
  drive_find_file: findFile,
  drive_find_folder: findFolder,
  drive_get_file_metadata: getFileMetadata,
  drive_download_file: downloadFile,
  drive_export_workspace_file: exportWorkspaceFile,
  drive_create_file: createFile,
  drive_create_file_from_text: createFileFromText,
  drive_create_folder: createFolder,
  drive_copy_file_advanced: copyFileAdvanced,
  drive_create_shortcut: createShortcut,
  drive_move_file: moveFile,
  drive_update_file_metadata: updateFileMetadata,
  drive_trash_file: trashFile,
  drive_untrash_file: untrashFile,
  drive_list_permissions: listPermissions,
  drive_create_permission: createPermission,
  drive_update_permission: updatePermission,
  drive_delete_permission: deletePermission,
};
