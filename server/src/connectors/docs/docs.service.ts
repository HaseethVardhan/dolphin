import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";

import type { DocsAccess } from "../../agent-core/tools/docs-access.ts";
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
import { type DocsAccount, DocsClient } from "./docs-client.ts";

const exportPdfSchema = z
  .object({
    file_id: z.string().nullish().transform((v) => v ?? undefined),
    display_url: z.string().nullish().transform((v) => v ?? undefined),
    size_bytes: z.number().int().nullish().transform((v) => v ?? undefined),
    download_url: downloadableFileSchema,
  })
  .loose();

/** What Dolphin may do in the Google Docs of a user. Executes directly when requested. */
@Injectable()
export class DocsService {
  private readonly logger = new Logger(DocsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(DocsClient) private readonly docs: DocsClient,
    @Inject(AttachmentService) private readonly attachments: AttachmentService,
  ) {}

  async connectionOf(userId: string): Promise<ConnectionRow | undefined> {
    const row = await this.connections.find(userId, "google_docs");
    return row?.status === "active" ? row : undefined;
  }

  open(row: ConnectionRow, info: WorkspaceReplyInfo): DocsAccess {
    const account: DocsAccount = { userId: row.userId, accountId: row.vendorConnectionId };
    const { use, read, write, createOnce } = createWorkspaceRunner({
      connectorId: "google_docs",
      serviceName: "Google Docs",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });

    const w = (action: string, tool: Parameters<DocsClient["call"]>[1], input: Record<string, unknown>, ...keys: string[]) =>
      write(action, idsOf(input, ...keys), () => this.docs.call(account, tool, input, true));
    const r = (tool: Parameters<DocsClient["call"]>[1], input: Record<string, unknown>) =>
      read(() => this.docs.call(account, tool, input, false));
    const c = (action: string, tool: Parameters<DocsClient["call"]>[1], input: Record<string, unknown>, ...keys: string[]) =>
      createOnce(action, aboutKey(input, ...keys), () => this.docs.call(account, tool, input, true));

    return {
      account: row.externalAccount,
      copyDocument: (input) => c("copy_document", "GOOGLEDOCS_COPY_DOCUMENT", input, "document_id", "title"),
      createAndPopulateTable: (input) => w("create_and_populate_table", "GOOGLEDOCS_CREATE_AND_POPULATE_TABLE", input, "documentId"),
      createDocument: (input) => c("create_document", "GOOGLEDOCS_CREATE_DOCUMENT", input, "title"),
      createDocumentMarkdown: (input) => c("create_document_markdown", "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN", input, "title"),
      createDriveFile: (input) => c("create_drive_file", "GOOGLEDOCS_CREATE_DRIVE_FILE", input, "name", "mime_type"),
      createFooter: (input) => w("create_footer", "GOOGLEDOCS_CREATE_FOOTER", input, "document_id"),
      createFootnote: (input) => w("create_footnote", "GOOGLEDOCS_CREATE_FOOTNOTE", input, "documentId"),
      createHeader: (input) => w("create_header", "GOOGLEDOCS_CREATE_HEADER", input, "documentId"),
      createNamedRange: (input) => w("create_named_range", "GOOGLEDOCS_CREATE_NAMED_RANGE", input, "documentId"),
      createParagraphBullets: (input) => w("create_paragraph_bullets", "GOOGLEDOCS_CREATE_PARAGRAPH_BULLETS", input, "document_id"),
      createTab: (input) => w("create_tab", "GOOGLEDOCS_CREATE_TAB", input, "document_id"),
      deleteContentRange: (input) => w("delete_content_range", "GOOGLEDOCS_DELETE_CONTENT_RANGE", input, "document_id"),
      deleteFooter: (input) => w("delete_footer", "GOOGLEDOCS_DELETE_FOOTER", input, "document_id", "footer_id"),
      deleteHeader: (input) => w("delete_header", "GOOGLEDOCS_DELETE_HEADER", input, "document_id", "header_id"),
      deleteNamedRange: (input) => w("delete_named_range", "GOOGLEDOCS_DELETE_NAMED_RANGE", input, "document_id"),
      deleteParagraphBullets: (input) => w("delete_paragraph_bullets", "GOOGLEDOCS_DELETE_PARAGRAPH_BULLETS", input, "document_id"),
      deleteTab: (input) => w("delete_tab", "GOOGLEDOCS_DELETE_TAB", input, "document_id", "tab_id"),
      deleteTableColumn: (input) => w("delete_table_column", "GOOGLEDOCS_DELETE_TABLE_COLUMN", input, "document_id"),
      deleteTableRow: (input) => w("delete_table_row", "GOOGLEDOCS_DELETE_TABLE_ROW", input, "documentId"),
      exportDocumentAsPdf: (input) =>
        use(async () => {
          await assertDailyFileQuota(this.attachments, row.userId);
          const raw = await this.docs.call(account, "GOOGLEDOCS_EXPORT_DOCUMENT_AS_PDF", input);
          const parsed = parseResponse("Google Docs", exportPdfSchema, raw);
          return saveDownloadedFile(this.attachments, row.userId, parsed.download_url, {
            knownSizeBytes: parsed.size_bytes,
            signal: info.signal,
            displayUrl: parsed.display_url,
            fileId: parsed.file_id ?? (typeof input.file_id === "string" ? input.file_id : undefined),
          });
        }),
      getDriveFileMetadata: (input) => r("GOOGLEDOCS_GET_DOCS_DRIVE_FILE_METADATA", input),
      getSpreadsheetValues: (input) => r("GOOGLEDOCS_GET_DOCS_SPREADSHEET_VALUES", input),
      getDocumentById: (input) => r("GOOGLEDOCS_GET_DOCUMENT_BY_ID", input),
      getDocumentEndIndex: (input) => r("GOOGLEDOCS_GET_DOCUMENT_END_INDEX", input),
      getDocumentPlaintext: (input) => r("GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT", input),
      insertImageInTableCell: (input) => w("insert_image_in_table_cell", "GOOGLEDOCS_INSERT_IMAGE_IN_TABLE_CELL", input, "document_id"),
      insertInlineImage: (input) => w("insert_inline_image", "GOOGLEDOCS_INSERT_INLINE_IMAGE", input, "documentId"),
      insertPageBreak: (input) => w("insert_page_break", "GOOGLEDOCS_INSERT_PAGE_BREAK", input, "documentId"),
      insertTable: (input) => w("insert_table", "GOOGLEDOCS_INSERT_TABLE_ACTION", input, "documentId"),
      insertTableColumn: (input) => w("insert_table_column", "GOOGLEDOCS_INSERT_TABLE_COLUMN", input, "document_id"),
      insertTableRow: (input) => w("insert_table_row", "GOOGLEDOCS_INSERT_TABLE_ROW", input, "document_id"),
      insertText: (input) => w("insert_text", "GOOGLEDOCS_INSERT_TEXT_ACTION", input, "document_id"),
      insertTextInTableCell: (input) => w("insert_text_in_table_cell", "GOOGLEDOCS_INSERT_TEXT_IN_TABLE_CELL", input, "document_id"),
      listDriveItemPermissions: (input) => r("GOOGLEDOCS_LIST_DRIVE_ITEM_PERMISSIONS", input),
      listSpreadsheetCharts: (input) => r("GOOGLEDOCS_LIST_SPREADSHEET_CHARTS", input),
      replaceAllText: (input) => w("replace_all_text", "GOOGLEDOCS_REPLACE_ALL_TEXT", input, "document_id"),
      replaceImage: (input) => w("replace_image", "GOOGLEDOCS_REPLACE_IMAGE", input, "document_id"),
      searchDocuments: (input) => r("GOOGLEDOCS_SEARCH_DOCUMENTS", input),
      unmergeTableCells: (input) => w("unmerge_table_cells", "GOOGLEDOCS_UNMERGE_TABLE_CELLS", input, "documentId"),
      updateDocumentMarkdown: (input) => w("update_document_markdown", "GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN", input, "id"),
      updateDocumentSectionMarkdown: (input) => w("update_document_section_markdown", "GOOGLEDOCS_UPDATE_DOCUMENT_SECTION_MARKDOWN", input, "document_id"),
      updateDocumentStyle: (input) => w("update_document_style", "GOOGLEDOCS_UPDATE_DOCUMENT_STYLE", input, "document_id"),
      updateExistingDocument: (input) => w("update_existing_document", "GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT", input, "document_id"),
      updateTableRowStyle: (input) => w("update_table_row_style", "GOOGLEDOCS_UPDATE_TABLE_ROW_STYLE", input, "documentId"),
      updateTabProperties: (input) => w("update_tab_properties", "GOOGLEDOCS_UPDATE_TAB_PROPERTIES", input, "document_id", "tab_id"),
      uploadDriveFile: (input) => c("upload_drive_file", "GOOGLEDOCS_UPLOAD_DRIVE_FILE", input, "name", "parent_folder_id"),
    };
  }
}
