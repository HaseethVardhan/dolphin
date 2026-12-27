import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";

import type { DriveAccess } from "../../agent-core/tools/drive-access.ts";
import { AttachmentService } from "../../files/attachment.service.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import {
  assertDailyFileQuota,
  downloadableFileSchema,
  saveDownloadedFile,
} from "../drive-file-limit.ts";
import { parseResponse } from "../workspace-helpers.ts";
import { aboutKey, createWorkspaceRunner, idsOf, type WorkspaceReplyInfo } from "../workspace-runner.ts";
import { type DriveAccount, DriveClient } from "./drive-client.ts";

const downloadResponseSchema = z
  .object({
    id: z.string().nullish().transform((v) => v ?? undefined),
    display_url: z.string().nullish().transform((v) => v ?? undefined),
    downloaded_file_content: downloadableFileSchema,
  })
  .loose();

const exportResponseSchema = z
  .object({
    file_id: z.string().nullish().transform((v) => v ?? undefined),
    display_url: z.string().nullish().transform((v) => v ?? undefined),
    size_bytes: z.number().int().nullish().transform((v) => v ?? undefined),
    file: downloadableFileSchema,
  })
  .loose();

/** What Dolphin may do in the Google Drive of a user. Executes directly when requested. */
@Injectable()
export class DriveService {
  private readonly logger = new Logger(DriveService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(DriveClient) private readonly drive: DriveClient,
    @Inject(AttachmentService) private readonly attachments: AttachmentService,
  ) {}

  async connectionOf(userId: string): Promise<ConnectionRow | undefined> {
    const row = await this.connections.find(userId, "google_drive");
    return row?.status === "active" ? row : undefined;
  }

  open(row: ConnectionRow, info: WorkspaceReplyInfo): DriveAccess {
    const account: DriveAccount = { userId: row.userId, accountId: row.vendorConnectionId };
    const { use, read, write, createOnce } = createWorkspaceRunner({
      connectorId: "google_drive",
      serviceName: "Google Drive",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });

    return {
      account: row.externalAccount,
      findFile: (input) => read(() => this.drive.call(account, "GOOGLEDRIVE_FIND_FILE", input)),
      findFolder: (input) => read(() => this.drive.call(account, "GOOGLEDRIVE_FIND_FOLDER", input)),
      getFileMetadata: (input) => read(() => this.drive.call(account, "GOOGLEDRIVE_GET_FILE_METADATA", input)),
      downloadFile: (input) =>
        use(async () => {
          await assertDailyFileQuota(this.attachments, row.userId);
          const raw = await this.drive.call(account, "GOOGLEDRIVE_DOWNLOAD_FILE", input);
          const parsed = parseResponse("Google Drive", downloadResponseSchema, raw);
          return saveDownloadedFile(this.attachments, row.userId, parsed.downloaded_file_content, {
            signal: info.signal,
            displayUrl: parsed.display_url,
            fileId: parsed.id ?? (typeof input.fileId === "string" ? input.fileId : undefined),
          });
        }),
      exportWorkspaceFile: (input) =>
        use(async () => {
          await assertDailyFileQuota(this.attachments, row.userId);
          const raw = await this.drive.call(account, "GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE", input);
          const parsed = parseResponse("Google Drive", exportResponseSchema, raw);
          return saveDownloadedFile(this.attachments, row.userId, parsed.file, {
            knownSizeBytes: parsed.size_bytes,
            signal: info.signal,
            displayUrl: parsed.display_url,
            fileId: parsed.file_id ?? (typeof input.fileId === "string" ? input.fileId : undefined),
          });
        }),
      createFile: (input) =>
        createOnce("create_file", aboutKey(input, "name", "mimeType", "parents"), () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_FILE", input, true),
        ),
      createFileFromText: (input) =>
        createOnce("create_file_from_text", aboutKey(input, "file_name", "parent_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT", input, true),
        ),
      createFolder: (input) =>
        createOnce("create_folder", aboutKey(input, "name", "parent_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_FOLDER", input, true),
        ),
      uploadFile: (input) =>
        createOnce("upload_file", aboutKey(input, "file_to_upload", "folder_to_upload_to"), () =>
          this.drive.call(account, "GOOGLEDRIVE_UPLOAD_FILE", input, true),
        ),
      copyFileAdvanced: (input) =>
        createOnce("copy_file", aboutKey(input, "fileId", "name", "parents"), () =>
          this.drive.call(account, "GOOGLEDRIVE_COPY_FILE_ADVANCED", input, true),
        ),
      createShortcut: (input) =>
        createOnce("create_shortcut", aboutKey(input, "target_id", "name"), () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_SHORTCUT_TO_FILE", input, true),
        ),
      moveFile: (input) =>
        write("move_file", idsOf(input, "file_id", "add_parents"), () =>
          this.drive.call(account, "GOOGLEDRIVE_MOVE_FILE", input, true),
        ),
      updateFileMetadata: (input) =>
        write("update_file_metadata", idsOf(input, "fileId"), () =>
          this.drive.call(account, "GOOGLEDRIVE_UPDATE_FILE_METADATA_PATCH", input, true),
        ),
      trashFile: (input) =>
        write("trash_file", idsOf(input, "file_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_TRASH_FILE", input, true),
        ),
      untrashFile: (input) =>
        write("untrash_file", idsOf(input, "file_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_UNTRASH_FILE", input, true),
        ),
      listPermissions: (input) => read(() => this.drive.call(account, "GOOGLEDRIVE_LIST_PERMISSIONS", input)),
      createPermission: (input) =>
        write("create_permission", idsOf(input, "file_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_PERMISSION", input, true),
        ),
      updatePermission: (input) =>
        write("update_permission", idsOf(input, "fileId", "permissionId"), () =>
          this.drive.call(account, "GOOGLEDRIVE_UPDATE_PERMISSION", input, true),
        ),
      deletePermission: (input) =>
        write("delete_permission", idsOf(input, "file_id", "permission_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_DELETE_PERMISSION", input, true),
        ),
    };
  }
}
