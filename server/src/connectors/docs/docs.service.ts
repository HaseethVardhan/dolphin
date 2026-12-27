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
import { accountOf, type ReplyInfo } from "../reply-info.ts";
import { createWorkspaceRunner, idsOf } from "../workspace-runner.ts";
import { DocsClient } from "./docs-client.ts";

const exportPdfSchema = z
  .object({
    file_id: z.string().nullish().transform((v) => v ?? undefined),
    display_url: z.string().nullish().transform((v) => v ?? undefined),
    size_bytes: z.number().int().nullish().transform((v) => v ?? undefined),
    download_url: downloadableFileSchema,
  })
  .loose();

/** What Dolphin may do in the Google Docs of a user. Whether the user has to agree first is decided before it gets here. */
@Injectable()
export class DocsService {
  private readonly logger = new Logger(DocsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(DocsClient) private readonly docs: DocsClient,
    @Inject(AttachmentService) private readonly attachments: AttachmentService,
  ) {}

  open(row: ConnectionRow, info: ReplyInfo): DocsAccess {
    const account = accountOf(row, info);
    const { use, read, write, createOnce, addOnce } = createWorkspaceRunner({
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
      createOnce(action, input, keys, () => this.docs.call(account, tool, input, true));
    const a = (action: string, tool: Parameters<DocsClient["call"]>[1], input: Record<string, unknown>) =>
      addOnce(action, input, idsOf(input, "document_id", "documentId"), () => this.docs.call(account, tool, input, true));

    return {
      account: row.externalAccount,
      copyDocument: (input) => c("copy_document", "GOOGLEDOCS_COPY_DOCUMENT", input, "document_id", "title"),
      createAndPopulateTable: (input) => a("create_and_populate_table", "GOOGLEDOCS_CREATE_AND_POPULATE_TABLE", input),
      createDocument: (input) => c("create_document", "GOOGLEDOCS_CREATE_DOCUMENT", input, "title"),
      createDocumentMarkdown: (input) => c("create_document_markdown", "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN", input, "title"),
      createFooter: (input) => a("create_footer", "GOOGLEDOCS_CREATE_FOOTER", input),
      createFootnote: (input) => a("create_footnote", "GOOGLEDOCS_CREATE_FOOTNOTE", input),
      createHeader: (input) => a("create_header", "GOOGLEDOCS_CREATE_HEADER", input),
      createParagraphBullets: (input) => w("create_paragraph_bullets", "GOOGLEDOCS_CREATE_PARAGRAPH_BULLETS", input, "document_id"),
      createTab: (input) => a("create_tab", "GOOGLEDOCS_CREATE_TAB", input),
      deleteContentRange: (input) => w("delete_content_range", "GOOGLEDOCS_DELETE_CONTENT_RANGE", input, "document_id"),
      deleteFooter: (input) => w("delete_footer", "GOOGLEDOCS_DELETE_FOOTER", input, "document_id", "footer_id"),
      deleteHeader: (input) => w("delete_header", "GOOGLEDOCS_DELETE_HEADER", input, "document_id", "header_id"),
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
      getDocumentById: (input) => r("GOOGLEDOCS_GET_DOCUMENT_BY_ID", input),
      getDocumentEndIndex: (input) => r("GOOGLEDOCS_GET_DOCUMENT_END_INDEX", input),
      getDocumentPlaintext: (input) => r("GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT", input),
      insertImageInTableCell: (input) => a("insert_image_in_table_cell", "GOOGLEDOCS_INSERT_IMAGE_IN_TABLE_CELL", input),
      insertInlineImage: (input) => a("insert_inline_image", "GOOGLEDOCS_INSERT_INLINE_IMAGE", input),
      insertPageBreak: (input) => a("insert_page_break", "GOOGLEDOCS_INSERT_PAGE_BREAK", input),
      insertTable: (input) => a("insert_table", "GOOGLEDOCS_INSERT_TABLE_ACTION", input),
      insertTableColumn: (input) => a("insert_table_column", "GOOGLEDOCS_INSERT_TABLE_COLUMN", input),
      insertTableRow: (input) => a("insert_table_row", "GOOGLEDOCS_INSERT_TABLE_ROW", input),
      insertText: (input) => a("insert_text", "GOOGLEDOCS_INSERT_TEXT_ACTION", input),
      insertTextInTableCell: (input) => a("insert_text_in_table_cell", "GOOGLEDOCS_INSERT_TEXT_IN_TABLE_CELL", input),
      listDriveItemPermissions: (input) => r("GOOGLEDOCS_LIST_DRIVE_ITEM_PERMISSIONS", input),
      replaceAllText: (input) => w("replace_all_text", "GOOGLEDOCS_REPLACE_ALL_TEXT", input, "document_id"),
      replaceImage: (input) => w("replace_image", "GOOGLEDOCS_REPLACE_IMAGE", input, "document_id"),
      searchDocuments: (input) => r("GOOGLEDOCS_SEARCH_DOCUMENTS", input),
      updateDocumentMarkdown: (input) => w("update_document_markdown", "GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN", input, "id"),
      updateDocumentSectionMarkdown: (input) => a("update_document_section_markdown", "GOOGLEDOCS_UPDATE_DOCUMENT_SECTION_MARKDOWN", input),
      updateDocumentStyle: (input) => w("update_document_style", "GOOGLEDOCS_UPDATE_DOCUMENT_STYLE", input, "document_id"),
      updateExistingDocument: (input) => a("update_existing_document", "GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT", input),
      updateTabProperties: (input) => w("update_tab_properties", "GOOGLEDOCS_UPDATE_TAB_PROPERTIES", input, "document_id", "tab_id"),
    };
  }
}
