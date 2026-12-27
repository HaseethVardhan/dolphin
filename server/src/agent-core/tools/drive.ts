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

const findFile = tool({
  description: "The comprehensive Google Drive search tool that handles all file and folder discovery needs. Use this for any file finding task - from simple name searches to complex queries with date filters, MIME types, permissions, c",
  inputSchema: z.object({
    q: z.string().describe("Query string to filter file results. Accepts both simple text searches and full Google Drive query syntax. **Simple Text Search:** Bare text (e.g., \"SAM RFP\") is auto-converted to fullText se").optional(),
    fields: z.string().describe("Selector specifying which fields to include in a partial response. Use '*' for all fields. **Default Behavior (Recommended for Discovery):** When omitted, returns essential file discovery fields: id,").optional(),
    spaces: z.string().describe("A comma-separated list of spaces to query. Supported values are 'drive', 'appDataFolder' and 'photos'.").optional(),
    corpora: z.enum(["user", "drive", "domain", "allDrives"]).describe("Specifies which collections of files to search. Defaults to 'allDrives' (searches My Drive + all accessible shared drives). **Values:** - `user` - Search only user's personal My Drive").optional(),
    driveId: z.string().describe("ID of the shared drive to search. When provided, 'corpora' will automatically be set to 'drive' (mutually exclusive with corpora='allDrives'). Required if 'corpora' is 'drive'.").optional(),
    orderBy: z.string().describe("Comma-separated sort keys. Ascending by default; add 'desc' for descending. Cannot be used when query (q) contains fullText search terms. **Valid Keys:** - `createdTime`, `modifiedTim").optional(),
    pageSize: z.number().int().describe("The maximum number of files to return per page.").optional(),
    folder_id: z.string().describe("ID of a specific folder to search within. This automatically adds \"'folder_id' in parents\" to the query. Can be combined with the 'q' parameter to further filter results within the folder. Use 'root'").optional(),
    pageToken: z.string().describe("The token for continuing a previous list request on the next page. IMPORTANT: This must be the exact opaque string from a previous response's 'nextPageToken' field - do not modify, truncate, URL-encod").optional(),
    include_labels: z.string().describe("A comma-separated list of label IDs to include in the `labelInfo` part of the response for each file. Empty strings are automatically treated as omitted.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. If 'includeItemsFromAllDrives' is true, this must also be true.").optional(),
    includeItemsFromAllDrives: z.boolean().describe("Whether both My Drive and shared drive items should be included in results. Must be true when corpora is 'drive' or 'allDrives'. If true, 'supportsAllDrives' should also be true.").optional(),
    include_permissions_for_view: z.string().describe("Specifies which additional view's permissions to include in the response. Must be either omitted entirely or set to 'published'. Empty strings are automatically treated as omitted.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.findFile(input),
});

const findFolder = tool({
  description: "Finds one page of Google Drive folders by name and optional parent. Use nextPageToken with page_token to retrieve additional pages.",
  inputSchema: z.object({
    starred: z.boolean().describe("Set to true to search for folders that are starred, or false for those that are not.").optional(),
    page_size: z.number().int().describe("The maximum number of folders to return in this call (1-1000). This action returns one page per call; use the response's nextPageToken to retrieve additional pages.").optional(),
    name_exact: z.string().describe("The exact name of the folder to search for as a string. This search is case-sensitive. Do not pass numbers - convert to string if needed.").optional(),
    page_token: z.string().describe("Opaque token for the next page. Omit for the first page, then pass the previous response's nextPageToken unchanged to continue the same search.").optional(),
    name_contains: z.string().describe("A substring to search for within folder names as a string. This search is case-insensitive.").optional(),
    modified_after: z.string().describe("Search for folders modified after a specific date and time. The timestamp must be in RFC 3339 format (e.g., '2023-01-15T10:00:00Z' or '2023-01-15T10:00:00.000Z').").optional(),
    parent_folder_id: z.string().describe("The ID of the parent folder to search within. Only folders directly inside this parent folder will be returned. You can find parent folder IDs by first searching for the parent folder by name. Support").optional(),
    name_not_contains: z.string().describe("A substring to exclude from folder names as a string. Folders with names containing this substring will not be returned. This search is case-insensitive.").optional(),
    full_text_contains: z.string().describe("A string to search for within the folder's name or description (NOT the content of files inside the folder). This search is case-insensitive. Note: Google Drive's fullText search on folders only match").optional(),
    full_text_not_contains: z.string().describe("A string to exclude from the folder's name or description (NOT the content of files inside the folder). This search is case-insensitive. Note: Google Drive's fullText search on folders only matches th").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.findFolder(input),
});

const getFileMetadata = tool({
  description: "Gets a Drive file's metadata by ID, optionally returning only the metadata selected by `fields`. Use `fields` such as `id,name,mimeType,parents,modifiedTime` when a compact partial response is needed; omit it for Google'",
  inputSchema: z.object({
    fields: z.string().describe("Comma-separated list of fields to include in the response. Use this for partial responses to request only specific metadata fields. Common fields: id, name, mimeType, webViewLink, webContentLink, crea").optional(),
    fileId: z.string().describe("The Google Drive file ID (an opaque alphanumeric string like '1a2b3c4d5e6f7g8h9i0j'), NOT a file name. If you only have a file name, use GOOGLEDRIVE_FIND_FILE or GOOGLEDRIVE_LIST_FILES to get the file"),
    includeLabels: z.string().describe("A comma-separated list of IDs of labels to include in the labelInfo part of the response.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. Defaults to true to ensure files in shared drives are accessible.").optional(),
    includePermissionsForView: z.string().describe("Specifies which additional view's permissions to include in the response. Only 'published' is supported.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.getFileMetadata(input),
});

const downloadFile = tool({
  description: "Opens a file in Drive and gives you what is in it, in words: PDF, Word, Excel, PowerPoint, text and pictures, up to 20 MB. A long one is cut. For a Google document use `docs_get_document_plaintext` when you have it, or leave this to `drive_export_workspace_file`. It does not give the user a file.",
  inputSchema: z.object({
    fileId: z.string().describe("The unique identifier of the file to be downloaded from Google Drive. Must be a valid Google Drive file ID containing only alphanumeric characters, hyphens, and underscores. File paths with slashes (/"),
    mime_type: z.enum(["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.oasis.opendocument.text", "application/rtf", "application/pdf", "text/plain", "application/zip", "application/epub+zip", "text/html", "text/markdown", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.oasis.opendocument.spreadsheet", "text/csv", "text/tab-separated-values", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.oasis.opendocument.presentation", "image/jpeg", "image/png", "image/svg+xml", "application/vnd.google-apps.script+json", "application/vnd.google-apps.vid"]).describe("ONLY for Google Workspace documents (Docs, Sheets, Slides, Drawings). Specifies the export format. Has NO effect on regular files (PDFs, images, videos, Office documents, etc.) - they are always downl").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.downloadFile(input),
});

const exportWorkspaceFile = tool({
  description: "Opens a Google document, spreadsheet, presentation or drawing and gives you what is in it, in words. Use text/markdown or text/plain for documents, text/csv for the first sheet, the XLSX type for all sheets, and application/pdf for presentations and drawings. It does not give the user a file: for that, send them the link of the file.",
  inputSchema: z.object({
    fileId: z.string().describe("The ID of the Google Workspace file to export. Must be a valid file ID for a Google Docs, Sheets, Slides, Drawings, or Apps Script file."),
    mimeType: z.enum(["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.oasis.opendocument.text", "application/rtf", "application/pdf", "text/plain", "application/zip", "application/epub+zip", "text/markdown", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.oasis.opendocument.spreadsheet", "text/csv", "text/tab-separated-values", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.oasis.opendocument.presentation", "image/jpeg", "image/png", "image/svg+xml", "application/vnd.google-apps.script+json"]).describe("The MIME type of the format requested for this export. Supported formats depend on the source file type: Google Docs -> DOCX, ODT, RTF, PDF, TXT, HTML (ZIP), EPUB, Markdown; Google Sheets -> XLSX, ODS"),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.exportWorkspaceFile(input),
});

const createFile = tool({
  description: "Creates a new file or folder in Google Drive. Supports both metadata-only creation (for folders and empty documents) and file upload with content. When file_to_upload is provided, uploads the actual file bytes; otherwise",
  inputSchema: z.object({
    name: z.string().describe("The name of the file. While optional, providing a meaningful name is strongly recommended. If not specified, Google Drive will create the file with name 'Untitled'.").optional(),
    fields: z.string().describe("A comma-separated list of fields to include in the response.").optional(),
    parents: z.array(z.string()).describe("Google Drive folder ID (not folder name) where the file will be created. Must be a list with exactly one folder ID (e.g., ['1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs07X8ygaR']). Folder IDs are long alphanumer").optional(),
    starred: z.boolean().describe("Whether the user has starred the file.").optional(),
    mimeType: z.enum(["application/vnd.google-apps.folder", "application/vnd.google-apps.document", "application/vnd.google-apps.spreadsheet", "application/vnd.google-apps.presentation", "application/vnd.google-apps.drawing", "application/vnd.google-apps.form", "application/vnd.google-apps.script", "application/vnd.google-apps.shortcut", "application/vnd.google-apps.site", "application/vnd.google-apps.map", "application/vnd.google-apps.jam", "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.oasis.opendocument.text", "application/rtf", "text/plain", "text/html", "text/markdown", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.oasis.opendocument.spreadsheet", "text/csv", "text/tab-separated-values", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.oasis.opendocument.presentation", "image/jpeg", "image/png", "image/gif", "image/bmp", "image/webp", "image/svg+xml", "image/tiff", "video/mp4", "video/x-msvideo", "video/quicktime", "video/x-ms-wmv", "video/webm", "audio/mpeg", "audio/wav", "audio/ogg", "application/zip", "application/vnd.rar", "application/x-tar", "application/gzip", "application/x-7z-compressed", "application/json", "application/xml", "application/x-yaml", "application/epub+zip", "application/octet-stream"]).describe("Common MIME types for Google Drive file creation.").optional(),
    description: z.string().describe("A short description of the file.").optional(),
    file_to_upload: z.record(z.string(), z.unknown()).describe("Optional file content to upload. If provided, the file will be created with the actual content from this upload. If omitted, creates an empty file (for folders) or empty Google Workspace document. Use").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createFile(input),
});

const createFileFromText = tool({
  description: "Creates a Google Drive file from text, with support for Google Workspace formats and an optional parent folder. Returns file metadata at the top level; files can inherit parent permissions, and shared-drive targets are n",
  inputSchema: z.object({
    file_name: z.string().describe("Required. Desired name for the new file on Google Drive. Also accepts 'title' or 'name' as aliases."),
    mime_type: z.string().describe("MIME type for the new file, determining how Google Drive interprets its content. Must exactly match the content type — a mismatched value (e.g., `text/plain` for HTML) breaks Drive previews and downst").optional(),
    parent_id: z.string().describe("IMPORTANT: Must be a valid Google Drive folder ID that exists and you have access to. Do NOT pass folder names - only folder IDs work. If omitted, the file is created in the root of 'My Drive'. To get").optional(),
    text_content: z.string().describe("Required. Plain text content to be written into the new file. Also accepts 'content', 'body', or 'text' as aliases. Only the documented aliases (`content`, `body`, `text`) are accepted; undocumented k"),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createFileFromText(input),
});

const createFolder = tool({
  description: "Creates a Google Drive folder, optionally inside an existing parent specified by ID or exact name. If multiple folders match a parent name, it uses the first match; use a parent ID to avoid ambiguity.",
  inputSchema: z.object({
    name: z.string().describe("Name for the new folder. This is a required field."),
    parent_id: z.string().describe("ID or exact name of an EXISTING parent folder. IMPORTANT: The parent folder MUST already exist - this action will NOT create parent folders automatically. If you need to create nested folders, first u").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createFolder(input),
});

const uploadFile = tool({
  description: "Upload a new file to Google Drive, optionally placing it in a specified folder. If no folder ID is provided, it is uploaded to the Drive root.",
  inputSchema: z.object({
    file_to_upload: z.record(z.string(), z.unknown()).describe("File to upload to Google Drive (max 5MB). Use a clear filename and accurate MIME type, for example `application/pdf`; incorrect values can cause Drive to convert or misrender the file."),
    folder_to_upload_to: z.string().describe("Optional ID of the target Google Drive folder; can be obtained using 'Find Folder' or similar actions. Invalid or missing IDs silently fall back to Drive root with no error — resolve the correct folde").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.uploadFile(input),
});

const copyFileAdvanced = tool({
  description: "Creates a copy of a file and applies any requested updates with patch semantics. Use when you need to duplicate a file with advanced options like label inclusion, visibility settings, or custom metadata.",
  inputSchema: z.object({
    name: z.string().describe("The name of the copied file. If not provided, the copied file will have the same name as the original, prefixed with 'Copy of '.").optional(),
    fields: z.string().describe("Selector specifying which fields to include in a partial response. Use comma-separated field paths.").optional(),
    fileId: z.string().describe("The ID of the file to copy. This is the unique identifier for the file on Google Drive."),
    parents: z.array(z.string()).describe("The IDs of the parent folders which contain the file. If not specified as part of a copy request, the file inherits any discoverable parents of the source file.").optional(),
    starred: z.boolean().describe("Whether the user has starred the file.").optional(),
    trashed: z.boolean().describe("Whether the file has been trashed.").optional(),
    mimeType: z.string().describe("The MIME type of the file. Google Drive attempts to automatically detect an appropriate value from uploaded content, if no value is provided.").optional(),
    properties: z.record(z.string(), z.unknown()).describe("A collection of arbitrary key-value pairs which are visible to all apps. Entries with null values are cleared in update and copy requests.").optional(),
    createdTime: z.string().describe("The time at which the file was created (RFC 3339 date-time).").optional(),
    description: z.string().describe("A short description of the copied file.").optional(),
    ocrLanguage: z.string().describe("A language hint for OCR processing during image import (ISO 639-1 code).").optional(),
    modifiedTime: z.string().describe("The last time the file was modified by anyone (RFC 3339 date-time). Note that setting modifiedTime will also update modifiedByMeTime for the user.").optional(),
    appProperties: z.record(z.string(), z.unknown()).describe("A collection of arbitrary key-value pairs which are private to the requesting app. Entries with null values are cleared in update and copy requests. These properties can only be retrieved using an aut").optional(),
    includeLabels: z.string().describe("A comma-separated list of IDs of labels to include in the labelInfo part of the response.").optional(),
    folderColorRgb: z.string().describe("The color for a folder or a shortcut to a folder as an RGB hex string. The supported colors are published in the folderColorPalette field of the About resource.").optional(),
    writersCanShare: z.boolean().describe("Whether users with only writer permission can modify the file's permissions. Not populated for items in shared drives.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives.").optional(),
    supportsTeamDrives: z.boolean().describe("Deprecated: Use supportsAllDrives instead.").optional(),
    enforceSingleParent: z.boolean().describe("Deprecated. Copying files into multiple folders is no longer supported. Use shortcuts instead.").optional(),
    keepRevisionForever: z.boolean().describe("Whether to set the 'keepForever' field in the new head revision. This is only applicable to files with binary content in Google Drive. Only 200 revisions for the file can be kept forever. If the limit").optional(),
    ignoreDefaultVisibility: z.boolean().describe("Whether to ignore the domain's default visibility settings for the created file. Domain administrators can choose to make all uploaded files visible to the domain by default; this parameter bypasses t").optional(),
    includePermissionsForView: z.string().describe("Specifies which additional view's permissions to include in the response. Only 'published' is supported.").optional(),
    copyRequiresWriterPermission: z.boolean().describe("Whether the options to copy, print, or download this file should be disabled for readers and commenters.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.copyFileAdvanced(input),
});

const createShortcut = tool({
  description: "Tool to create a shortcut to a file or folder in Google Drive. Use when you need to link to an existing Drive item from another location without duplicating it. The shortcut receives its own distinct file ID (capture fro",
  inputSchema: z.object({
    name: z.string().describe("The name of the shortcut."),
    target_id: z.string().describe("The ID of the file or folder that this shortcut points to."),
    includeLabels: z.string().describe("A comma-separated list of IDs of labels to include in the labelInfo part of the response.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. Recommended to set to true if interacting with shared drives.").optional(),
    keepRevisionForever: z.boolean().describe("Whether to set the 'keepForever' field in the new head revision.").optional(),
    ignoreDefaultVisibility: z.boolean().describe("Whether to ignore the domain's default visibility settings for the created file.").optional(),
    includePermissionsForView: z.enum(["published"]).describe("Enum for includePermissionsForView parameter.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createShortcut(input),
});

const moveFile = tool({
  description: "Moves a file to another Google Drive folder. At least one of `add_parents` or `remove_parents` is required; calls with neither are rejected. Supply `add_parents` with the destination folder ID; if `remove_parents` is omi",
  inputSchema: z.object({
    file_id: z.string().describe("The ID of the file to move. Must be a non-empty string."),
    add_parents: z.string().describe("The ID of the single destination folder (e.g., '1FmTIJYwTENUDXOKyNJp7OmcRBvP_6DmT'). Folder names are not accepted. When remove_parents is omitted, the action checks the file's current parent and remo").optional(),
    ocr_language: z.string().describe("A language hint for OCR processing during image import (ISO 639-1 code).").optional(),
    include_labels: z.string().describe("A comma-separated list of IDs of labels to include in the `labelInfo` part of the response.").optional(),
    remove_parents: z.string().describe("A comma-separated list of current parent folder IDs to remove. This is optional when add_parents is supplied because the action checks and removes the current parent automatically. For My Drive files").optional(),
    supports_all_drives: z.boolean().describe("Whether the request supports both My Drive and shared drives. Set this to true when the source file or destination folder is in a shared drive; otherwise Google can return not-found or unsupported-dri").optional(),
    keep_revision_forever: z.boolean().describe("Whether to set the 'keepForever' field in the new head revision. This is only applicable to files with binary content in Google Drive.").optional(),
    include_permissions_for_view: z.string().describe("Specifies which additional view's permissions to include in the response. Only 'published' is supported.").optional(),
    use_content_as_indexable_text: z.boolean().describe("Whether to use the uploaded content as indexable text.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.moveFile(input),
});

const updateFileMetadata = tool({
  description: "Tool to update file metadata using the Drive API v2 PATCH method. Use when you need to modify file properties like title, description, or labels using patch semantics.",
  inputSchema: z.object({
    ocr: z.boolean().describe("Whether to attempt OCR on .jpg, .png, .gif, or .pdf uploads.").optional(),
    title: z.string().describe("The title of the file. Used to change the name of the file.").optional(),
    fileId: z.string().describe("The ID of the file to update."),
    labels: z.record(z.string(), z.unknown()).describe("A group of labels for the file. For example: {'starred': true, 'trashed': false, 'restricted': false, 'viewed': true}.").optional(),
    pinned: z.boolean().describe("Whether to pin the new revision. A file can have a maximum of 200 pinned revisions.").optional(),
    mimeType: z.string().describe("The MIME type of the file.").optional(),
    addParents: z.string().describe("Comma-separated list of parent IDs to add.").optional(),
    properties: z.array(z.unknown()).describe("The list of properties.").optional(),
    description: z.string().describe("A short description of the file.").optional(),
    newRevision: z.boolean().describe("Whether a blob upload should create a new revision. If not set, a new revision is created.").optional(),
    ocrLanguage: z.string().describe("If ocr is true, hints at the language to use. Valid values are BCP 47 codes.").optional(),
    modifiedDate: z.string().describe("Last time this file was modified by anyone (RFC 3339 date-time). Requires setModifiedDate=true.").optional(),
    includeLabels: z.string().describe("A comma-separated list of IDs of labels to include in the labelInfo part of the response.").optional(),
    indexableText: z.record(z.string(), z.unknown()).describe("Indexable text attributes for the file (can be used to improve fulltext queries).").optional(),
    removeParents: z.string().describe("Comma-separated list of parent IDs to remove.").optional(),
    setModifiedDate: z.boolean().describe("Whether to set the modified date using the value supplied in the request body.").optional(),
    writersCanShare: z.boolean().describe("Whether writers can share the document with other users.").optional(),
    updateViewedDate: z.boolean().describe("Whether to update the view date after successfully updating the file.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. Defaults to true.").optional(),
    timedTextLanguage: z.string().describe("The language of the timed text.").optional(),
    timedTextTrackName: z.string().describe("The timed text track name.").optional(),
    includePermissionsForView: z.string().describe("Specifies which additional view's permissions to include in the response. Only 'published' is supported.").optional(),
    useContentAsIndexableText: z.boolean().describe("Whether to use the content as indexable text.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.updateFileMetadata(input),
});

const trashFile = tool({
  description: "Tool to move a file or folder to trash (soft delete). Use when you need to delete a file but want to allow recovery via UNTRASH_FILE. This action is distinct from permanent deletion and provides a safer cleanup workflow.",
  inputSchema: z.object({
    fields: z.string().describe("Comma-separated list of fields to include in the response. Use to limit the amount of data returned. If omitted, returns basic file metadata.").optional(),
    file_id: z.string().describe("The ID of the file to trash."),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. Defaults to true.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.trashFile(input),
});

const untrashFile = tool({
  description: "Restore a file from Google Drive trash. The file must still be in the trash; this does not recover permanently deleted files.",
  inputSchema: z.object({
    file_id: z.string().describe("The ID of the file to untrash."),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.untrashFile(input),
});

const listPermissions = tool({
  description: "Lists a page of permissions for a file or shared drive. Use the returned next page token to retrieve further pages when present.",
  inputSchema: z.object({
    fields: z.string().describe("FieldMask selecting the permission-list fields to return. Use comma-separated fields and parentheses for nested permission fields, for example 'nextPageToken,permissions(id,type,role,emailAddress)'. L").optional(),
    fileId: z.string().describe("The ID of the file or shared drive. Must be a non-empty string."),
    pageSize: z.number().int().describe("The maximum number of permissions to return per page. When not set for files in a shared drive, at most 100 results will be returned. When not set for files that are not in a shared drive, the entire").optional(),
    pageToken: z.string().describe("The token for continuing a previous list request on the next page. This should be set to the value of 'nextPageToken' from the previous response.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. Default: false").optional(),
    useDomainAdminAccess: z.boolean().describe("Issue the request as a domain administrator; if set to true, then theRequester will be granted access if the file ID parameter refers to a shared drive and the requester is an administrator of the dom").optional(),
    includePermissionsForView: z.string().describe("Specifies which additional view's permissions to include in the response. Only 'published' is supported.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.listPermissions(input),
});

const createPermission = tool({
  description: "Tool to create a permission for a file or shared drive. Use when you need to share a file or folder with users, groups, domains, or make it publicly accessible. **Warning:** Concurrent permissions operations on the same ",
  inputSchema: z.object({
    role: z.enum(["owner", "organizer", "fileOrganizer", "writer", "commenter", "reader"]).describe("The role granted by this permission. Valid values are: owner, organizer, fileOrganizer, writer, commenter, reader."),
    type: z.enum(["user", "group", "domain", "anyone"]).describe("The type of the grantee. When creating a permission, if type is 'user' or 'group', you must provide an emailAddress. When type is 'domain', you must provide a domain. There isn't extra information req"),
    domain: z.string().describe("The domain to which this permission refers. Required when type is 'domain'.").optional(),
    file_id: z.string().describe("The ID of the file or shared drive."),
    email_address: z.string().describe("The email address of the user or group to which this permission refers. Required when type is 'user' or 'group'.").optional(),
    email_message: z.string().describe("A plain text custom message to include in the notification email.").optional(),
    expiration_time: z.string().describe("The time at which this permission will expire (RFC 3339 date-time). Expiration times can only be set on user and group permissions, must be in the future, and cannot be more than a year in the future.").optional(),
    transfer_ownership: z.boolean().describe("Whether to transfer ownership to the specified user and downgrade the current owner to a writer. This parameter is required as an acknowledgement of the side effect.").optional(),
    supports_all_drives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives.").optional(),
    allow_file_discovery: z.boolean().describe("Whether the permission allows the file to be discovered through search. This is only applicable for permissions of type 'domain' or 'anyone'.").optional(),
    move_to_new_owners_root: z.boolean().describe("This parameter will only take effect if the item is not in a shared drive and the request is attempting to transfer the ownership of the item. If set to true, the item will be moved to the new owner's").optional(),
    send_notification_email: z.boolean().describe("Whether to send a notification email when sharing to users or groups. This defaults to true for users and groups, and is not allowed for other requests. It must not be disabled for ownership transfers").optional(),
    use_domain_admin_access: z.boolean().describe("Issue the request as a domain administrator; if set to true, then the requester will be granted access if the file ID parameter refers to a shared drive and the requester is an administrator of the do").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.createPermission(input),
});

const updatePermission = tool({
  description: "Tool to update a permission with patch semantics. Use when you need to modify an existing permission for a file or shared drive. Inherited or domain-managed permissions may not be editable; verify editability with GOOGLE",
  inputSchema: z.object({
    fileId: z.string().describe("The ID of the file or shared drive."),
    permission: z.record(z.string(), z.unknown()).describe("The permission resource to update. Only 'role' and 'expirationTime' can be updated. Role changes take effect immediately and can be difficult to reverse; confirm intent before applying."),
    permissionId: z.string().describe("The ID of the permission. For anyone-type permissions, use 'anyone' as the permission ID."),
    removeExpiration: z.boolean().describe("Whether to remove the expiration date.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives. Must be set to true when operating on shared drives; omitting this causes the request to fail.").optional(),
    transferOwnership: z.boolean().describe("Whether to transfer ownership to the specified user and downgrade the current owner to a writer. This parameter is required as an acknowledgement of the side effect when set to true.").optional(),
    useDomainAdminAccess: z.boolean().describe("Issue the request as a domain administrator; if set to true, then the requester will be granted access if the file ID parameter refers to a shared drive and the requester is an administrator of the do").optional(),
    enforceExpansiveAccess: z.boolean().describe("Whether the request should enforce expansive access rules. This field is deprecated, it is recommended to use `permissionDetails` instead.").optional(),
  }),
  contextSchema: driveAccessSchema,
  execute: (input, { context }) => context.updatePermission(input),
});

const deletePermission = tool({
  description: "Deletes a specified permission from a file or shared drive by permission ID; deleting other permissions does not remove an existing public-access permission. Check the returned success flag: an owner permission that cann",
  inputSchema: z.object({
    file_id: z.string().describe("The ID of the file or shared drive."),
    permission_id: z.string().describe("The unique ID of the permission to delete. IMPORTANT: You MUST first call GOOGLEDRIVE_LIST_PERMISSIONS with the file_id to retrieve valid permission IDs. Permission IDs are opaque identifiers assigned"),
    supportsAllDrives: z.boolean().describe("Whether the requesting application supports both My Drives and shared drives.").optional(),
    useDomainAdminAccess: z.boolean().describe("Issue the request as a domain administrator; if set to true, then the requester will be granted access if the file ID parameter refers to a shared drive and the requester is an administrator of the do").optional(),
  }),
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
  drive_upload_file: uploadFile,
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
