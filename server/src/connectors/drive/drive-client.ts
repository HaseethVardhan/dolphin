import { Inject, Injectable } from "@nestjs/common";

import { type Account, ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:drive`, which compares every call below with what Composio says of it.
 */
export const GOOGLE_DRIVE_VERSION = "20261208_00";

/** All Google Drive operations offered to Dolphin. */
export const GOOGLE_DRIVE_TOOLS = {
  GOOGLEDRIVE_FIND_FILE: ["q", "fields", "corpora", "driveId", "orderBy", "pageSize", "folder_id", "pageToken"],
  GOOGLEDRIVE_FIND_FOLDER: ["starred", "page_size", "name_exact", "page_token", "name_contains", "modified_after", "parent_folder_id", "name_not_contains", "full_text_contains", "full_text_not_contains"],
  GOOGLEDRIVE_GET_FILE_METADATA: ["fields", "fileId", "supportsAllDrives"],
  GOOGLEDRIVE_DOWNLOAD_FILE: ["fileId", "mime_type"],
  GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE: ["fileId", "mimeType"],
  GOOGLEDRIVE_CREATE_FILE: ["name", "parents", "starred", "mimeType", "description"],
  GOOGLEDRIVE_CREATE_FILE_FROM_TEXT: ["file_name", "mime_type", "parent_id", "text_content"],
  GOOGLEDRIVE_CREATE_FOLDER: ["name", "parent_id"],
  GOOGLEDRIVE_COPY_FILE_ADVANCED: ["name", "fileId", "parents", "supportsAllDrives"],
  GOOGLEDRIVE_CREATE_SHORTCUT_TO_FILE: ["name", "target_id", "supportsAllDrives"],
  GOOGLEDRIVE_MOVE_FILE: ["file_id", "add_parents", "remove_parents", "supports_all_drives"],
  GOOGLEDRIVE_UPDATE_FILE_METADATA_PATCH: ["title", "fileId", "labels", "description", "supportsAllDrives"],
  GOOGLEDRIVE_TRASH_FILE: ["file_id", "supportsAllDrives"],
  GOOGLEDRIVE_UNTRASH_FILE: ["file_id", "supportsAllDrives"],
  GOOGLEDRIVE_LIST_PERMISSIONS: ["fields", "fileId", "pageSize", "pageToken", "supportsAllDrives"],
  GOOGLEDRIVE_CREATE_PERMISSION: ["role", "type", "domain", "file_id", "email_address", "email_message", "expiration_time", "transfer_ownership", "supports_all_drives", "allow_file_discovery", "send_notification_email"],
  GOOGLEDRIVE_UPDATE_PERMISSION: ["fileId", "permission", "permissionId", "removeExpiration", "supportsAllDrives", "transferOwnership"],
  GOOGLEDRIVE_DELETE_PERMISSION: ["file_id", "permission_id", "supportsAllDrives"],
} as const satisfies Record<string, readonly string[]>;

/** Includes the account-lookup tool verified by `npm run check:drive`. */
export const GOOGLE_DRIVE_CHECK_TOOLS = {
  ...GOOGLE_DRIVE_TOOLS,
  GOOGLEDRIVE_GET_ABOUT: ["fields"],
} as const satisfies Record<string, readonly string[]>;

export type DriveTool = keyof typeof GOOGLE_DRIVE_TOOLS;

/** Google Drive as Composio offers it. Access tracking, file limits, and audit logging live in `DriveService`. */
@Injectable()
export class DriveClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  async accountOf(account: Account): Promise<string> {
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
    account: Account,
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
