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
import { accountOf, type ReplyInfo } from "../reply-info.ts";
import { createWorkspaceRunner, idsOf } from "../workspace-runner.ts";
import { DriveClient } from "./drive-client.ts";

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

/** What Dolphin may do in the Google Drive of a user. Whether the user has to agree first is decided before it gets here. */
@Injectable()
export class DriveService {
  private readonly logger = new Logger(DriveService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(DriveClient) private readonly drive: DriveClient,
    @Inject(AttachmentService) private readonly attachments: AttachmentService,
  ) {}

  open(row: ConnectionRow, info: ReplyInfo): DriveAccess {
    const account = accountOf(row, info);
    const { use, read, write, createOnce, addOnce } = createWorkspaceRunner({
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
        createOnce("create_file", input, ["name", "mimeType", "parents"], () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_FILE", input, true),
        ),
      createFileFromText: (input) =>
        createOnce("create_file_from_text", input, ["file_name", "parent_id"], () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT", input, true),
        ),
      createFolder: (input) =>
        createOnce("create_folder", input, ["name", "parent_id"], () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_FOLDER", input, true),
        ),
      copyFileAdvanced: (input) =>
        createOnce("copy_file", input, ["fileId", "name", "parents"], () =>
          this.drive.call(account, "GOOGLEDRIVE_COPY_FILE_ADVANCED", { supportsAllDrives: true, ...input }, true),
        ),
      createShortcut: (input) =>
        createOnce("create_shortcut", input, ["target_id", "name"], () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_SHORTCUT_TO_FILE", { supportsAllDrives: true, ...input }, true),
        ),
      moveFile: (input) =>
        write("move_file", idsOf(input, "file_id", "add_parents"), () =>
          this.drive.call(account, "GOOGLEDRIVE_MOVE_FILE", { supports_all_drives: true, ...input }, true),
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
          this.drive.call(account, "GOOGLEDRIVE_UNTRASH_FILE", { supportsAllDrives: true, ...input }, true),
        ),
      listPermissions: (input) => read(() => this.drive.call(account, "GOOGLEDRIVE_LIST_PERMISSIONS", { supportsAllDrives: true, ...input })),
      createPermission: (input) =>
        // They get a mail about it each time.
        addOnce("create_permission", input, idsOf(input, "file_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_CREATE_PERMISSION", { supports_all_drives: true, ...input }, true),
        ),
      updatePermission: (input) =>
        write("update_permission", idsOf(input, "fileId", "permissionId"), () =>
          this.drive.call(account, "GOOGLEDRIVE_UPDATE_PERMISSION", { supportsAllDrives: true, ...input }, true),
        ),
      deletePermission: (input) =>
        write("delete_permission", idsOf(input, "file_id", "permission_id"), () =>
          this.drive.call(account, "GOOGLEDRIVE_DELETE_PERMISSION", { supportsAllDrives: true, ...input }, true),
        ),
    };
  }
}
