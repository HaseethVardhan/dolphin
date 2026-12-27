import { Inject, Injectable } from "@nestjs/common";

import { ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:docs`, which compares every call below with what Composio says of it.
 */
export const GOOGLE_DOCS_VERSION = "20261214_00";

/** All 46 active Google Docs operations offered to Dolphin. */
export const GOOGLE_DOCS_TOOLS = {
  GOOGLEDOCS_COPY_DOCUMENT: ["title", "document_id", "include_shared_drives"],
  GOOGLEDOCS_CREATE_AND_POPULATE_TABLE: ["rows", "index", "tabId", "columns", "cellData", "segmentId", "documentId", "insertAtEndOfSegment"],
  GOOGLEDOCS_CREATE_DOCUMENT: ["text", "title"],
  GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN: ["title", "image_assets", "markdown_text"],
  GOOGLEDOCS_CREATE_DRIVE_FILE: ["name", "fields", "starred", "mime_type", "properties", "description", "app_properties", "parent_folder_id", "shortcut_target_id", "supports_all_drives"],
  GOOGLEDOCS_CREATE_FOOTER: ["type", "document_id", "section_break_location"],
  GOOGLEDOCS_CREATE_FOOTNOTE: ["location", "documentId", "endOfSegmentLocation"],
  GOOGLEDOCS_CREATE_HEADER: ["text", "type", "documentId", "sectionBreakLocation"],
  GOOGLEDOCS_CREATE_NAMED_RANGE: ["name", "tabId", "documentId", "rangeEndIndex", "rangeSegmentId", "rangeStartIndex"],
  GOOGLEDOCS_CREATE_PARAGRAPH_BULLETS: ["tabId", "document_id", "createParagraphBullets"],
  GOOGLEDOCS_CREATE_TAB: ["document_id", "tab_properties"],
  GOOGLEDOCS_DELETE_CONTENT_RANGE: ["range", "document_id"],
  GOOGLEDOCS_DELETE_FOOTER: ["tab_id", "footer_id", "document_id"],
  GOOGLEDOCS_DELETE_HEADER: ["tab_id", "header_id", "document_id"],
  GOOGLEDOCS_DELETE_NAMED_RANGE: ["document_id", "deleteNamedRange"],
  GOOGLEDOCS_DELETE_PARAGRAPH_BULLETS: ["range", "tab_id", "document_id"],
  GOOGLEDOCS_DELETE_TAB: ["tab_id", "document_id"],
  GOOGLEDOCS_DELETE_TABLE_COLUMN: ["requests", "document_id"],
  GOOGLEDOCS_DELETE_TABLE_ROW: ["documentId", "tableCellLocation"],
  GOOGLEDOCS_EXPORT_DOCUMENT_AS_PDF: ["file_id", "filename"],
  GOOGLEDOCS_GET_DOCS_DRIVE_FILE_METADATA: ["fields", "fileId", "includeLabels", "supportsAllDrives", "includePermissionsForView"],
  GOOGLEDOCS_GET_DOCS_SPREADSHEET_VALUES: ["range", "spreadsheet_id", "major_dimension", "value_render_option", "date_time_render_option"],
  GOOGLEDOCS_GET_DOCUMENT_BY_ID: ["id", "includeTabsContent"],
  GOOGLEDOCS_GET_DOCUMENT_END_INDEX: ["tab_id", "segment_id", "document_id"],
  GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT: ["tab_ids", "document_id", "include_tables", "include_footers", "include_headers", "include_footnotes", "table_row_delimiter", "include_tabs_content", "table_cell_delimiter"],
  GOOGLEDOCS_INSERT_IMAGE_IN_TABLE_CELL: ["uri", "document_id", "object_size", "cell_content_index", "table_cell_location"],
  GOOGLEDOCS_INSERT_INLINE_IMAGE: ["uri", "location", "documentId", "objectSize"],
  GOOGLEDOCS_INSERT_PAGE_BREAK: ["documentId", "insertPageBreak"],
  GOOGLEDOCS_INSERT_TABLE_ACTION: ["rows", "index", "tabId", "columns", "segmentId", "documentId", "insertAtEndOfSegment"],
  GOOGLEDOCS_INSERT_TABLE_COLUMN: ["requests", "document_id"],
  GOOGLEDOCS_INSERT_TABLE_ROW: ["requests", "document_id"],
  GOOGLEDOCS_INSERT_TEXT_ACTION: ["tab_id", "segment_id", "document_id", "append_to_end", "text_to_insert", "insertion_index"],
  GOOGLEDOCS_INSERT_TEXT_IN_TABLE_CELL: ["text", "tabId", "row_index", "document_id", "column_index", "table_start_index"],
  GOOGLEDOCS_LIST_DRIVE_ITEM_PERMISSIONS: ["fields", "fileId", "pageSize", "pageToken", "supportsAllDrives", "useDomainAdminAccess", "includePermissionsForView"],
  GOOGLEDOCS_LIST_SPREADSHEET_CHARTS: ["spreadsheet_id"],
  GOOGLEDOCS_REPLACE_ALL_TEXT: ["tab_ids", "find_text", "match_case", "document_id", "replace_text", "search_by_regex"],
  GOOGLEDOCS_REPLACE_IMAGE: ["document_id", "replace_image"],
  GOOGLEDOCS_SEARCH_DOCUMENTS: ["query", "order_by", "page_token", "max_results", "starred_only", "created_after", "modified_after", "shared_with_me", "include_trashed", "response_detail", "include_shared_drives"],
  GOOGLEDOCS_UNMERGE_TABLE_CELLS: ["documentId", "tableRange"],
  GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN: ["id", "tab_id", "markdown"],
  GOOGLEDOCS_UPDATE_DOCUMENT_SECTION_MARKDOWN: ["tab_id", "end_index", "document_id", "start_index", "markdown_text"],
  GOOGLEDOCS_UPDATE_DOCUMENT_STYLE: ["fields", "tab_id", "document_id", "document_style"],
  GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT: ["edit_docs", "document_id"],
  GOOGLEDOCS_UPDATE_TABLE_ROW_STYLE: ["documentId", "updateTableRowStyle"],
  GOOGLEDOCS_UPDATE_TAB_PROPERTIES: ["fields", "tab_id", "document_id", "tab_properties"],
  GOOGLEDOCS_UPLOAD_DRIVE_FILE: ["file", "name", "fields", "mime_type", "description", "parent_folder_id", "supports_all_drives"],
} as const satisfies Record<string, readonly string[]>;

export type DocsTool = keyof typeof GOOGLE_DOCS_TOOLS;

/** Whose Google Docs it is, with the id that Composio gave the account. */
export interface DocsAccount {
  userId: string;
  accountId: string;
}

/** Google Docs as Composio offers it. Access tracking, file limits, and audit logging live in `DocsService`. */
@Injectable()
export class DocsClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  /** Verifies that the connected Docs token can reach Google Docs. Composio has no profile endpoint for Docs. */
  async verify(account: DocsAccount): Promise<void> {
    await this.call(account, "GOOGLEDOCS_SEARCH_DOCUMENTS", { max_results: 1 }, false);
  }

  call<T extends DocsTool>(
    account: DocsAccount,
    tool: T,
    input: Record<string, unknown>,
    isWrite = false,
  ): Promise<unknown> {
    const allowed = new Set<string>(GOOGLE_DOCS_TOOLS[tool]);
    const cleaned = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== undefined && allowed.has(key)),
    );
    return this.composio.run({ ...account, tool, version: GOOGLE_DOCS_VERSION, input: cleaned, isWrite });
  }
}
