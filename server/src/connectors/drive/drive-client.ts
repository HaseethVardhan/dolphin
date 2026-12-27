import { Inject, Injectable } from "@nestjs/common";

import { ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:drive`, which compares every call below with what Composio says of it.
 */
export const GOOGLE_DRIVE_VERSION = "20261208_00";

/** All 19 active Google Drive operations offered to Dolphin. */
export const GOOGLE_DRIVE_TOOLS = {
  GOOGLEDRIVE_FIND_FILE: ["q", "fields", "spaces", "corpora", "driveId", "orderBy", "pageSize", "folder_id", "pageToken", "include_labels", "supportsAllDrives", "includeItemsFromAllDrives", "include_permissions_for_view"],
  GOOGLEDRIVE_FIND_FOLDER: ["starred", "page_size", "name_exact", "page_token", "name_contains", "modified_after", "parent_folder_id", "name_not_contains", "full_text_contains", "full_text_not_contains"],
  GOOGLEDRIVE_GET_FILE_METADATA: ["fields", "fileId", "includeLabels", "supportsAllDrives", "includePermissionsForView"],
  GOOGLEDRIVE_DOWNLOAD_FILE: ["fileId", "mime_type"],
  GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE: ["fileId", "mimeType"],
  GOOGLEDRIVE_CREATE_FILE: ["name", "fields", "parents", "starred", "mimeType", "description", "file_to_upload"],
  GOOGLEDRIVE_CREATE_FILE_FROM_TEXT: ["file_name", "mime_type", "parent_id", "text_content"],
  GOOGLEDRIVE_CREATE_FOLDER: ["name", "parent_id"],
  GOOGLEDRIVE_UPLOAD_FILE: ["file_to_upload", "folder_to_upload_to"],
  GOOGLEDRIVE_COPY_FILE_ADVANCED: ["name", "fields", "fileId", "parents", "starred", "trashed", "mimeType", "properties", "createdTime", "description", "ocrLanguage", "modifiedTime", "appProperties", "includeLabels", "folderColorRgb", "writersCanShare", "supportsAllDrives", "supportsTeamDrives", "enforceSingleParent", "keepRevisionForever", "ignoreDefaultVisibility", "includePermissionsForView", "copyRequiresWriterPermission"],
  GOOGLEDRIVE_CREATE_SHORTCUT_TO_FILE: ["name", "target_id", "includeLabels", "supportsAllDrives", "keepRevisionForever", "ignoreDefaultVisibility", "includePermissionsForView"],
  GOOGLEDRIVE_MOVE_FILE: ["file_id", "add_parents", "ocr_language", "include_labels", "remove_parents", "supports_all_drives", "keep_revision_forever", "include_permissions_for_view", "use_content_as_indexable_text"],
  GOOGLEDRIVE_UPDATE_FILE_METADATA_PATCH: ["ocr", "title", "fileId", "labels", "pinned", "mimeType", "addParents", "properties", "description", "newRevision", "ocrLanguage", "modifiedDate", "includeLabels", "indexableText", "removeParents", "setModifiedDate", "writersCanShare", "updateViewedDate", "supportsAllDrives", "timedTextLanguage", "timedTextTrackName", "includePermissionsForView", "useContentAsIndexableText"],
  GOOGLEDRIVE_TRASH_FILE: ["fields", "file_id", "supportsAllDrives"],
  GOOGLEDRIVE_UNTRASH_FILE: ["file_id", "supportsAllDrives"],
  GOOGLEDRIVE_LIST_PERMISSIONS: ["fields", "fileId", "pageSize", "pageToken", "supportsAllDrives", "useDomainAdminAccess", "includePermissionsForView"],
  GOOGLEDRIVE_CREATE_PERMISSION: ["role", "type", "domain", "file_id", "email_address", "email_message", "expiration_time", "transfer_ownership", "supports_all_drives", "allow_file_discovery", "move_to_new_owners_root", "send_notification_email", "use_domain_admin_access"],
  GOOGLEDRIVE_UPDATE_PERMISSION: ["fileId", "permission", "permissionId", "removeExpiration", "supportsAllDrives", "transferOwnership", "useDomainAdminAccess", "enforceExpansiveAccess"],
  GOOGLEDRIVE_DELETE_PERMISSION: ["file_id", "permission_id", "supportsAllDrives", "useDomainAdminAccess"],
} as const satisfies Record<string, readonly string[]>;

/** Includes account-lookup tool verified by `npm run check:drive`. */
export const GOOGLE_DRIVE_CHECK_TOOLS = {
  GOOGLEDRIVE_FIND_FILE: ["q", "fields", "spaces", "corpora", "driveId", "orderBy", "pageSize", "folder_id", "pageToken", "include_labels", "supportsAllDrives", "includeItemsFromAllDrives", "include_permissions_for_view"],
  GOOGLEDRIVE_FIND_FOLDER: ["starred", "page_size", "name_exact", "page_token", "name_contains", "modified_after", "parent_folder_id", "name_not_contains", "full_text_contains", "full_text_not_contains"],
  GOOGLEDRIVE_GET_FILE_METADATA: ["fields", "fileId", "includeLabels", "supportsAllDrives", "includePermissionsForView"],
  GOOGLEDRIVE_DOWNLOAD_FILE: ["fileId", "mime_type"],
  GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE: ["fileId", "mimeType"],
  GOOGLEDRIVE_CREATE_FILE: ["name", "fields", "parents", "starred", "mimeType", "description", "file_to_upload"],
  GOOGLEDRIVE_CREATE_FILE_FROM_TEXT: ["file_name", "mime_type", "parent_id", "text_content"],
  GOOGLEDRIVE_CREATE_FOLDER: ["name", "parent_id"],
  GOOGLEDRIVE_UPLOAD_FILE: ["file_to_upload", "folder_to_upload_to"],
  GOOGLEDRIVE_COPY_FILE_ADVANCED: ["name", "fields", "fileId", "parents", "starred", "trashed", "mimeType", "properties", "createdTime", "description", "ocrLanguage", "modifiedTime", "appProperties", "includeLabels", "folderColorRgb", "writersCanShare", "supportsAllDrives", "supportsTeamDrives", "enforceSingleParent", "keepRevisionForever", "ignoreDefaultVisibility", "includePermissionsForView", "copyRequiresWriterPermission"],
  GOOGLEDRIVE_CREATE_SHORTCUT_TO_FILE: ["name", "target_id", "includeLabels", "supportsAllDrives", "keepRevisionForever", "ignoreDefaultVisibility", "includePermissionsForView"],
  GOOGLEDRIVE_MOVE_FILE: ["file_id", "add_parents", "ocr_language", "include_labels", "remove_parents", "supports_all_drives", "keep_revision_forever", "include_permissions_for_view", "use_content_as_indexable_text"],
  GOOGLEDRIVE_UPDATE_FILE_METADATA_PATCH: ["ocr", "title", "fileId", "labels", "pinned", "mimeType", "addParents", "properties", "description", "newRevision", "ocrLanguage", "modifiedDate", "includeLabels", "indexableText", "removeParents", "setModifiedDate", "writersCanShare", "updateViewedDate", "supportsAllDrives", "timedTextLanguage", "timedTextTrackName", "includePermissionsForView", "useContentAsIndexableText"],
  GOOGLEDRIVE_TRASH_FILE: ["fields", "file_id", "supportsAllDrives"],
  GOOGLEDRIVE_UNTRASH_FILE: ["file_id", "supportsAllDrives"],
  GOOGLEDRIVE_LIST_PERMISSIONS: ["fields", "fileId", "pageSize", "pageToken", "supportsAllDrives", "useDomainAdminAccess", "includePermissionsForView"],
  GOOGLEDRIVE_CREATE_PERMISSION: ["role", "type", "domain", "file_id", "email_address", "email_message", "expiration_time", "transfer_ownership", "supports_all_drives", "allow_file_discovery", "move_to_new_owners_root", "send_notification_email", "use_domain_admin_access"],
  GOOGLEDRIVE_UPDATE_PERMISSION: ["fileId", "permission", "permissionId", "removeExpiration", "supportsAllDrives", "transferOwnership", "useDomainAdminAccess", "enforceExpansiveAccess"],
  GOOGLEDRIVE_DELETE_PERMISSION: ["file_id", "permission_id", "supportsAllDrives", "useDomainAdminAccess"],
  GOOGLEDRIVE_GET_ABOUT: ["fields"],
} as const satisfies Record<string, readonly string[]>;

export type DriveTool = keyof typeof GOOGLE_DRIVE_TOOLS;

/** Whose Google Drive it is, with the id that Composio gave the account. */
export interface DriveAccount {
  userId: string;
  accountId: string;
}

/** Google Drive as Composio offers it. Access tracking, file limits, and audit logging live in `DriveService`. */
@Injectable()
export class DriveClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  async accountOf(account: DriveAccount): Promise<string> {
    const data = await this.composio.run({
      ...account,
      tool: "GOOGLEDRIVE_GET_ABOUT",
      version: GOOGLE_DRIVE_VERSION,
      input: { fields: "user" },
      isWrite: false,
    });
    const user = (data as { user?: { emailAddress?: unknown; displayName?: unknown } } | null)?.user;
    if (typeof user?.emailAddress === "string" && user.emailAddress.trim()) return user.emailAddress.trim().toLowerCase();
    if (typeof user?.displayName === "string" && user.displayName.trim()) return user.displayName.trim();
    return "Google Drive";
  }

  call<T extends DriveTool>(
    account: DriveAccount,
    tool: T,
    input: Record<string, unknown>,
    isWrite = false,
  ): Promise<unknown> {
    const allowed = new Set<string>(GOOGLE_DRIVE_TOOLS[tool]);
    const cleaned = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== undefined && allowed.has(key)),
    );
    return this.composio.run({ ...account, tool, version: GOOGLE_DRIVE_VERSION, input: cleaned, isWrite });
  }
}
