import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { docsAccessSchema } from "./docs-access.ts";

const LONGEST_SUBJECT = 60;

export function docsSubjectOf(key: string) {
  return (input: Record<string, unknown>): string | null => {
    const value = input[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
  };
}

const copyDocument = tool({
  description: "Tool to create a copy of an existing Google Document. Use this to duplicate a document, for example, when using an existing document as a template. The copied document will have a default title (e.g., 'Copy of [original ",
  inputSchema: z.object({
    title: z.string().describe("The title for the new copied document. If not provided, the title will be 'Copy of [original document's title]'.").optional(),
    document_id: z.string().describe("The ID of the Google Document to be copied."),
    include_shared_drives: z.boolean().describe("Whether to support copying documents from shared drives. Defaults to True.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.copyDocument(input),
});

const createAndPopulateTable = tool({
  description: "Creates a table in a Google Document and attempts to populate its cells with the provided text. Table creation and cell population are separate steps, so a failure after creation can leave the table in the document.",
  inputSchema: z.object({
    rows: z.number().int().describe("The number of rows in the table. Must be between 1 and 20."),
    index: z.number().int().describe("The zero-based index where the table will be inserted, in UTF-16 code units. The index must be strictly less than the segment's end index. To insert at the end of a segment, omit this parameter and se").optional(),
    tabId: z.string().describe("The tab that the location is in. When omitted, the request is applied to the first tab.").optional(),
    columns: z.number().int().describe("The number of columns in the table. Must be between 1 and 20."),
    cellData: z.array(z.unknown()).describe("A 2D array (list of lists) containing the text content for each cell. The outer list represents rows, and each inner list represents columns. Must match the dimensions specified by 'rows' and 'columns"),
    segmentId: z.string().describe("The ID of the header, footer or footnote the location is in. An empty segment ID signifies the document's body.").optional(),
    documentId: z.string().describe("The ID of the document to update."),
    insertAtEndOfSegment: z.boolean().describe("If true, inserts the table at the end of the segment (document body, header, or footer specified by segment_id). If false or omitted, and 'index' is not provided, it defaults to inserting at the end o").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createAndPopulateTable(input),
});

const createDocument = tool({
  description: "Creates a new Google Docs document using the provided title as filename and inserts the initial text at the beginning if non-empty, returning the document's ID and metadata (excluding body content).",
  inputSchema: z.object({
    text: z.string().describe("Optional initial text content to insert at the beginning of the new document. If not provided, an empty document will be created. For very large text (over 50,000 characters), the text will be inserte").optional(),
    title: z.string().describe("Title for the new document, used as its filename in Google Drive."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createDocument(input),
});

const createDocumentMarkdown = tool({
  description: "Creates a new Google Docs document, optionally initializing it with a title and content provided as Markdown text.",
  inputSchema: z.object({
    title: z.string().describe("The title for the new Google Docs document."),
    image_assets: z.array(z.unknown()).describe("Optional uploaded images that Markdown can reference by name. Use Markdown image syntax like ![Alt](attachment://diagram). Public HTTPS image URLs in markdown do not need image_assets.").optional(),
    markdown_text: z.string().describe("The initial content for the document, formatted as Markdown. Also accepts 'content' as an alias. Supports headings, real Google Docs lists including nested lists, multiple Markdown tables, task-list m").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createDocumentMarkdown(input),
});

const createDriveFile = tool({
  description: "Create a metadata-only Google Drive file, folder, or shortcut.",
  inputSchema: z.object({
    name: z.string().describe("Name of the Drive item. Google Drive supplies a default when omitted.").optional(),
    fields: z.string().describe("Drive partial-response field selector.").optional(),
    starred: z.boolean().describe("Whether the item is starred.").optional(),
    mime_type: z.string().describe("Drive MIME type, such as application/vnd.google-apps.folder.").optional(),
    properties: z.record(z.string(), z.unknown()).describe("Public custom properties.").optional(),
    description: z.string().describe("File description.").optional(),
    app_properties: z.record(z.string(), z.unknown()).describe("Private app custom properties.").optional(),
    parent_folder_id: z.string().describe("Parent Drive folder ID.").optional(),
    shortcut_target_id: z.string().describe("Target ID when creating a Drive shortcut.").optional(),
    supports_all_drives: z.boolean().describe("Support My Drive and shared drives.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createDriveFile(input),
});

const createFooter = tool({
  description: "Creates a footer in a Google document for the specified type and optional section. If the API reports that a footer already exists, the tool may return the document's existing default footer ID instead.",
  inputSchema: z.object({
    type: z.enum(["DEFAULT"]).describe("The type of footer to create."),
    document_id: z.string().describe("The ID of the document to create the footer in."),
    section_break_location: z.record(z.string(), z.unknown()).describe("The location of the SectionBreak immediately preceding the section whose SectionStyle this footer should belong to. If this is unset or refers to the first section break in the document, the footer ap").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createFooter(input),
});

const createFootnote = tool({
  description: "Tool to create a new footnote in a Google Document. Use this when you need to add a footnote at a specific location or at the end of the document body.",
  inputSchema: z.object({
    location: z.record(z.string(), z.unknown()).describe("Inserts the footnote reference at a specific index in the document. The segmentId within this Location object must be empty as footnotes can only be inserted in the document body.").optional(),
    documentId: z.string().describe("The ID of the document to create the footnote in."),
    endOfSegmentLocation: z.record(z.string(), z.unknown()).describe("Inserts the footnote reference at the end of the document body. The segmentId within this EndOfSegmentLocation object must be empty.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createFootnote(input),
});

const createHeader = tool({
  description: "Creates a header in a Google Document, optionally for a specified section, and can add text. For a document-level default header, it may reuse an existing header; text insertion is attempted separately and its success is",
  inputSchema: z.object({
    text: z.string().describe("Optional text content to add to the header after creation. If provided, the text will be inserted into the header at index 0.").optional(),
    type: z.enum(["HEADER_FOOTER_TYPE_UNSPECIFIED", "DEFAULT"]).describe("The type of header to create. Use 'DEFAULT' for the standard document header. Only one DEFAULT header can exist per document; if one already exists, the existing header ID will be returned.").optional(),
    documentId: z.string().describe("The ID of the document to create the header in."),
    sectionBreakLocation: z.record(z.string(), z.unknown()).describe("The location of the SectionBreak which begins the section this header should belong to. Only needed for section-specific headers.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createHeader(input),
});

const createNamedRange = tool({
  description: "Tool to create a new named range in a Google Document. Use this to assign a name to a specific part of the document for easier reference or programmatic manipulation.",
  inputSchema: z.object({
    name: z.string().describe("The name for the new named range. Must be 1-256 characters."),
    tabId: z.string().describe("Optional. The ID of the document tab containing this range. When omitted, Google Docs applies the request to the first tab.").optional(),
    documentId: z.string().describe("The ID of the document where the named range will be created."),
    rangeEndIndex: z.number().int().describe("The zero-based end index of the range."),
    rangeSegmentId: z.string().describe("Optional. The ID of the header, footer, or footnote. Empty for document body.").optional(),
    rangeStartIndex: z.number().int().describe("The zero-based start index of the range."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createNamedRange(input),
});

const createParagraphBullets = tool({
  description: "Tool to add bullets to paragraphs within a specified range in a Google Document. Use when you need to format a list or a set of paragraphs as bullet points.",
  inputSchema: z.object({
    tabId: z.string().describe("Optional tab ID to apply to createParagraphBullets.range.tabId. When omitted, Google Docs applies the request to the first tab.").optional(),
    document_id: z.string().describe("The ID of the document to update."),
    createParagraphBullets: z.record(z.string(), z.unknown()).describe("The request body for creating paragraph bullets in the document."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createParagraphBullets(input),
});

const createTab = tool({
  description: "Creates a new tab in a Google Docs document. Tabs allow you to organize document content into separate sections within a single document. Use this action when you need to add a new organizational tab to a document. When ",
  inputSchema: z.object({
    document_id: z.string().describe("The unique identifier of the Google Docs document where the tab will be created. This ID can be found in the document's URL."),
    tab_properties: z.record(z.string(), z.unknown()).describe("Properties of a tab to be created.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createTab(input),
});

const deleteContentRange = tool({
  description: "Tool to delete a range of content from a Google Document. Use when you need to remove a specific portion of text or other structural elements within a document. Note: Every segment (body, header, footer, footnote) in Goo",
  inputSchema: z.object({
    range: z.record(z.string(), z.unknown()).describe("The range of content to delete. Deleting text across paragraph boundaries may merge paragraphs and affect styles. Certain deletions can invalidate document structure (e.g., part of a surrogate pair, l"),
    document_id: z.string().describe("The ID of the document from which to delete content. This ID can be found in the URL of the Google Doc."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteContentRange(input),
});

const deleteFooter = tool({
  description: "Tool to delete a footer from a Google Document. Use when you need to remove a footer from a specific section or the default footer.",
  inputSchema: z.object({
    tab_id: z.string().describe("The tab that contains the footer to delete. When omitted, the request is applied to the first tab.").optional(),
    footer_id: z.string().describe("The ID of the footer to delete. Footer IDs are system-generated strings created by Google Docs. Obtain a valid footer ID from: (1) GOOGLEDOCS_CREATE_FOOTER response (footer_id field), or (2) GOOGLEDOC"),
    document_id: z.string().describe("The ID of the document to delete the footer from."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteFooter(input),
});

const deleteHeader = tool({
  description: "Deletes a specified header by ID from a Google Document, optionally targeting a document tab.",
  inputSchema: z.object({
    tab_id: z.string().describe("The tab containing the header to delete. When omitted, the request is applied to the first tab.").optional(),
    header_id: z.string().describe("The ID of the header to delete. If this header is defined on `DocumentStyle`, the reference to this header is removed, resulting in no header of that type for the first section of the document. If thi"),
    document_id: z.string().describe("The ID of the document from which to delete the header."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteHeader(input),
});

const deleteNamedRange = tool({
  description: "Tool to delete a named range from a Google Document. Use when you need to remove a previously defined named range by its ID or name.",
  inputSchema: z.object({
    document_id: z.string().describe("The ID of the document."),
    deleteNamedRange: z.record(z.string(), z.unknown()).describe("Specifies the named range to delete."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteNamedRange(input),
});

const deleteParagraphBullets = tool({
  description: "Tool to remove bullets from paragraphs within a specified range in a Google Document. Use when you need to clear bullet formatting from a section of a document.",
  inputSchema: z.object({
    range: z.record(z.string(), z.unknown()).describe("The range of the document from which to delete paragraph bullets. The range is applied to the document body by default. To specify a different segment (e.g. header, footer), include segment_id in the"),
    tab_id: z.string().describe("The ID of the tab the range is in. If omitted, it applies to the first tab or the singular tab in a single-tab document.").optional(),
    document_id: z.string().describe("The ID of the document to update."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteParagraphBullets(input),
});

const deleteTab = tool({
  description: "Deletes a tab from a Google Document. This action is irreversible — the tab cannot be recovered once removed. Use when you need to remove a tab and all its child tabs from a document's tab structure.",
  inputSchema: z.object({
    tab_id: z.string().describe("The ID of the tab to delete. If the tab has child tabs, they will also be deleted."),
    document_id: z.string().describe("The ID of the document containing the tab to delete."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteTab(input),
});

const deleteTableColumn = tool({
  description: "Tool to delete a column from a table in a Google Document. Use this tool when you need to remove a specific column from an existing table within a document.",
  inputSchema: z.object({
    requests: z.array(z.unknown()).describe("A list of requests to be applied to the document."),
    document_id: z.string().describe("The ID of the document to delete the table column from."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteTableColumn(input),
});

const deleteTableRow = tool({
  description: "Tool to delete a row from a table in a Google Document. Use when you need to remove a specific row from an existing table.",
  inputSchema: z.object({
    documentId: z.string().describe("The ID of the document."),
    tableCellLocation: z.record(z.string(), z.unknown()).describe("The reference table cell location from which the row will be deleted."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteTableRow(input),
});

const exportDocumentAsPdf = tool({
  description: "Gives you what a Google document says when it is a PDF, page by page. Use it only when the pages matter, and `docs_get_document_plaintext` otherwise. It does not give the user a file: for that, tell them to open the document and choose File, Download, PDF.",
  inputSchema: z.object({
    file_id: z.string().describe("The ID of the Google Docs file to export as PDF. This is the same as the document ID for Google Docs files - typically a 44-character alphanumeric string. Extract it from a Google Docs URL: https://do"),
    filename: z.string().describe("Optional suggested filename for the exported PDF (e.g., 'report.pdf'). If not provided, a default filename will be generated.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.exportDocumentAsPdf(input),
});

const getDriveFileMetadata = tool({
  description: "Get selected metadata fields for one Google Drive file by ID.",
  inputSchema: z.object({
    fields: z.string().describe("Drive partial-response field selector.").optional(),
    fileId: z.string().describe("Opaque Google Drive file ID."),
    includeLabels: z.string().describe("Comma-separated label IDs to include in labelInfo.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the request supports files in My Drive and shared drives.").optional(),
    includePermissionsForView: z.string().describe("Include permissions for the published view.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDriveFileMetadata(input),
});

const getSpreadsheetValues = tool({
  description: "Read cell values from one range in a Google Sheets spreadsheet.",
  inputSchema: z.object({
    range: z.string().describe("An A1 or R1C1 notation range to read, including a sheet name when needed, such as 'Sheet1!A1:D100'."),
    spreadsheet_id: z.string().describe("The Google Sheets spreadsheet ID from the spreadsheet URL."),
    major_dimension: z.enum(["ROWS", "COLUMNS"]).describe("Whether the outer values array represents rows or columns.").optional(),
    value_render_option: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("How cell values are represented in the response.").optional(),
    date_time_render_option: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("How dates, times, and durations are represented when value_render_option is UNFORMATTED_VALUE.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getSpreadsheetValues(input),
});

const getDocumentById = tool({
  description: "Retrieves an existing Google Document by its ID; will error if the document is not found.",
  inputSchema: z.object({
    id: z.string().describe("The unique identifier for a native Google Docs document (typically a 44-character alphanumeric string). Accepts either a document ID or a full Google Docs URL (e.g., https://docs.google.com/document/d"),
    includeTabsContent: z.boolean().describe("When true, request includeTabsContent=true so the response includes document.tabs with content for all tabs. When false, Google Docs returns the legacy first-tab content fields.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDocumentById(input),
});

const getDocumentEndIndex = tool({
  description: "Retrieves the end index and paragraph structure of a Google Document or specific segment. Use this action when you need to determine valid insertion points for text operations, especially before using insertText requests",
  inputSchema: z.object({
    tab_id: z.string().describe("The ID of the document tab to get the end index from. When omitted, the request is applied to the first tab.").optional(),
    segment_id: z.string().describe("The ID of the header, footer, or footnote segment to get the end index for. Leave empty or omit to get the end index of the document body.").optional(),
    document_id: z.string().describe("The ID of the document to retrieve the end index from."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDocumentEndIndex(input),
});

const getDocumentPlaintext = tool({
  description: "Retrieve a Google Doc by ID and return a best-effort plain-text rendering. Converts document structure into plain text including paragraphs, lists, and tables without requiring clients to traverse complex Docs API JSON.",
  inputSchema: z.object({
    tab_ids: z.array(z.string()).describe("Optional tab IDs to include when include_tabs_content=true. Nested child tabs are searched recursively.").optional(),
    document_id: z.string().describe("The unique identifier for the Google Document. Accepts either a document ID (typically a 44-character alphanumeric string) or a full Google Docs URL. When a URL is provided, the document ID will be au"),
    include_tables: z.boolean().describe("Whether to include table content in the plain text output. Tables are rendered with configurable cell and row delimiters.").optional(),
    include_footers: z.boolean().describe("Whether to include footer text in the plain text output. Footers are appended with a clear section separator.").optional(),
    include_headers: z.boolean().describe("Whether to include header text in the plain text output. Headers are appended with a clear section separator.").optional(),
    include_footnotes: z.boolean().describe("Whether to include footnote text in the plain text output. Footnotes are appended with a clear section separator.").optional(),
    table_row_delimiter: z.string().describe("The delimiter to use between table rows (default: newline character).").optional(),
    include_tabs_content: z.boolean().describe("When true, fetch the document using includeTabsContent=true query parameter to render all tabs. When false, only the main body content is rendered.").optional(),
    table_cell_delimiter: z.string().describe("The delimiter to use between table cells (default: tab character).").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDocumentPlaintext(input),
});

const insertImageInTableCell = tool({
  description: "Inserts an image from a URI at a position in a Google Document table cell identified by table start index, row and column. The table lookup searches top-level body content, including the specified top-level tab when prov",
  inputSchema: z.object({
    uri: z.string().describe("The URI of the image to insert. Must be a publicly accessible direct image URL (no redirects or viewer links). Images must be less than 50MB, not exceed 25 megapixels, and be in PNG, JPEG, or GIF form"),
    document_id: z.string().describe("The ID of the document containing the table."),
    object_size: z.record(z.string(), z.unknown()).describe("The size of the image. If not specified, the image is rendered at its intrinsic size.").optional(),
    cell_content_index: z.number().int().describe("The zero-based offset within the table cell's content where the image should be inserted. Each table cell contains a paragraph, and this index specifies the position within that paragraph. Use 0 to in").optional(),
    table_cell_location: z.record(z.string(), z.unknown()).describe("The location of the table cell where the image should be inserted. Specify the table's start index, row index, and column index to identify the target cell."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertImageInTableCell(input),
});

const insertInlineImage = tool({
  description: "Tool to insert an image from a given URI at a specified location in a Google Document as an inline image. Use when you need to add an image to a document programmatically.",
  inputSchema: z.object({
    uri: z.string().describe("The URI of the image. Must be a publicly accessible direct image URL (no redirects or viewer links like Google Drive preview pages). Images must be less than 50MB, not exceed 25 megapixels, and be in"),
    location: z.record(z.string(), z.unknown()).describe("The location in the document to insert the image. The index field is required to specify the insertion point."),
    documentId: z.string().describe("The ID of the document to update."),
    objectSize: z.record(z.string(), z.unknown()).describe("The size of the image. If not specified, the image is rendered at its intrinsic size.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertInlineImage(input),
});

const insertPageBreak = tool({
  description: "Tool to insert a page break into a Google Document. Use when you need to start new content on a fresh page, such as at the end of a chapter or section.",
  inputSchema: z.object({
    documentId: z.string().describe("The ID of the document to update."),
    insertPageBreak: z.unknown().describe("The details for the insertPageBreak request."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertPageBreak(input),
});

const insertTable = tool({
  description: "Tool to insert a table into a Google Document. Use when you need to add a new table at a specific location or at the end of a segment (like document body, header, or footer) in a document.",
  inputSchema: z.object({
    rows: z.number().int().describe("The number of rows in the table."),
    index: z.number().int().describe("The zero-based index where the table will be inserted, in UTF-16 code units. IMPORTANT: The index must be strictly less than the segment's end index (you cannot insert at the exact end position using").optional(),
    tabId: z.string().describe("The tab that the location is in. When omitted, the request is applied to the first tab.").optional(),
    columns: z.number().int().describe("The number of columns in the table."),
    segmentId: z.string().describe("The ID of the header, footer or footnote the location is in. An empty segment ID signifies the document's body.").optional(),
    documentId: z.string().describe("The ID of the document to update."),
    insertAtEndOfSegment: z.boolean().describe("If true, inserts the table at the end of the segment (document body, header, or footer specified by segment_id). This is the recommended way to append content to the end of a segment, as using an inde").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTable(input),
});

const insertTableColumn = tool({
  description: "Tool to insert a new column into a table in a Google Document. Use this tool when you need to add a column to an existing table at a specific location.",
  inputSchema: z.object({
    requests: z.array(z.unknown()).describe("A list of insert table column requests. Multiple requests can be sent in a single call to insert columns at different locations in the document."),
    document_id: z.string().describe("The ID of the document to update."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTableColumn(input),
});

const insertTableRow = tool({
  description: "Inserts a new row into a table in a Google Document at a specified location. Use this action when you need to add a row to an existing table, either above or below a reference cell location.",
  inputSchema: z.object({
    requests: z.array(z.unknown()).describe("A list of insert table row requests. Multiple requests can be sent in a single call to insert rows at different locations in the document."),
    document_id: z.string().describe("The ID of the document to update."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTableRow(input),
});

const insertText = tool({
  description: "Tool to insert a string of text at a specified location within a Google Document. Use when you need to add new text content to an existing document. IMPORTANT: Two ways to specify insertion location: 1. Use 'insertion_in",
  inputSchema: z.object({
    tab_id: z.string().describe("The ID of the document tab to insert text into. When omitted, Google Docs applies the request to the first tab.").optional(),
    segment_id: z.string().describe("The ID of the header, footer or footnote to insert text into. Leave empty or omit to insert into the document body. Works with both append_to_end and insertion_index modes.").optional(),
    document_id: z.string().describe("The ID of the document to insert text into."),
    append_to_end: z.boolean().describe("Set to true to append text to the end of the document body. When true, the 'insertion_index' parameter is ignored. This is the recommended way to add text at the end of a document as it avoids index b").optional(),
    text_to_insert: z.string().describe("The string of text to insert. Alternatively, you can provide this as 'text'."),
    insertion_index: z.number().int().describe("The zero-based UTF-16 code unit index where text will be inserted. Alternatively, you can provide this as 'index'. CRITICAL CONSTRAINTS: (1) The index MUST fall within the bounds of an EXISTING paragr").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertText(input),
});

const insertTextInTableCell = tool({
  description: "Insert text into a Google Docs table using the table's start index and zero-based row and column positions. Existing table content can cause the text to be inserted outside the requested cell.",
  inputSchema: z.object({
    text: z.string().describe("The text to insert into the table cell."),
    tabId: z.string().describe("The ID of the document tab containing the table. When omitted, the request is applied to the first tab.").optional(),
    row_index: z.number().int().describe("The zero-based row index of the target cell (0 for first row, 1 for second row, etc.)."),
    document_id: z.string().describe("The ID of the document containing the table."),
    column_index: z.number().int().describe("The zero-based column index of the target cell (0 for first column, 1 for second column, etc.)."),
    table_start_index: z.number().int().describe("The zero-based index where the target table starts in the document, in UTF-16 code units. To find this index, use GOOGLEDOCS_GET_DOCUMENT_BY_ID to retrieve the document structure and locate the table'"),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTextInTableCell(input),
});

const listDriveItemPermissions = tool({
  description: "List permissions for a Google Drive file, folder, or shared drive.",
  inputSchema: z.object({
    fields: z.string().describe("Drive partial-response selector for the permission page.").optional(),
    fileId: z.string().describe("Opaque Drive file or shared drive ID."),
    pageSize: z.number().int().describe("Maximum number of permissions to return on this page (1-100).").optional(),
    pageToken: z.string().describe("Token from a prior next_page_token for the next page.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the request supports My Drive and shared drives.").optional(),
    useDomainAdminAccess: z.boolean().describe("Use eligible Workspace administrator access for a shared drive.").optional(),
    includePermissionsForView: z.string().describe("Include permissions for the published view.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.listDriveItemPermissions(input),
});

const listSpreadsheetCharts = tool({
  description: "Tool to retrieve a list of all charts from a specified Google Sheets spreadsheet. Use when you need to get chart IDs and their specifications for embedding or referencing elsewhere, such as in Google Docs.",
  inputSchema: z.object({
    spreadsheet_id: z.string().describe("The ID of the Google Sheets spreadsheet from which to retrieve charts."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.listSpreadsheetCharts(input),
});

const replaceAllText = tool({
  description: "Replaces occurrences of text in a Google Document, either across the document or in selected tabs. Supports case-sensitive matching and regular expressions.",
  inputSchema: z.object({
    tab_ids: z.array(z.string()).describe("Optional. A list of specific tab IDs to perform the replacement on. If not provided, replacement occurs on all tabs.").optional(),
    find_text: z.string().describe("The text to search for in the document. Cannot be empty."),
    match_case: z.boolean().describe("Indicates whether the search should be case sensitive. Defaults to False (case insensitive).").optional(),
    document_id: z.string().describe("The ID of the document to update."),
    replace_text: z.string().describe("The text that will replace the matched text."),
    search_by_regex: z.boolean().describe("Optional. If True, the find_text is treated as a regular expression. Defaults to False.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.replaceAllText(input),
});

const replaceImage = tool({
  description: "Tool to replace a specific image in a document with a new image from a URI. Use when you need to update an existing image within a Google Doc.",
  inputSchema: z.object({
    document_id: z.string().describe("The ID of the document containing the image to replace."),
    replace_image: z.record(z.string(), z.unknown()).describe("The details of the image replacement request."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.replaceImage(input),
});

const searchDocuments = tool({
  description: "Search for Google Documents using various filters including name, content, date ranges, and more.",
  inputSchema: z.object({
    query: z.string().describe("Search query to filter documents. Provide either: (1) Plain text to search in document content (e.g., 'quarterly report'), which will search fullText, or (2) Drive API query syntax with operators like").optional(),
    order_by: z.string().describe("Order results by field. Common options: 'modifiedTime desc', 'modifiedTime asc', 'name', 'createdTime desc'").optional(),
    page_token: z.string().describe("Token for continuing a previous search request on the next page. Use the next_page_token from the previous response to retrieve additional results.").optional(),
    max_results: z.number().int().describe("Maximum number of documents to return per page (1-100). Defaults to 10. Use page_token for pagination when more results are available.").optional(),
    starred_only: z.boolean().describe("Whether to return only starred documents. Defaults to False.").optional(),
    created_after: z.string().describe("Return documents created after this date. Use RFC 3339 format like '2024-01-01T00:00:00Z'.").optional(),
    modified_after: z.string().describe("Return documents modified after this date. Use RFC 3339 format like '2024-01-01T00:00:00Z'.").optional(),
    shared_with_me: z.boolean().describe("Whether to return only documents shared with the current user. Defaults to False.").optional(),
    include_trashed: z.boolean().describe("Whether to include documents in trash. Defaults to False.").optional(),
    response_detail: z.enum(["minimal", "full"]).describe("Level of detail in the response. 'minimal' returns only essential fields (id, name, modifiedTime, webViewLink) for efficient token usage. 'full' returns comprehensive metadata including permissions, o").optional(),
    include_shared_drives: z.boolean().describe("Whether to include documents from shared drives you have access to. Defaults to True.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.searchDocuments(input),
});

const unmergeTableCells = tool({
  description: "Tool to unmerge previously merged cells in a table. Use this when you need to revert merged cells in a Google Document table back to their individual cell states.",
  inputSchema: z.object({
    documentId: z.string().describe("The ID of the document to unmerge table cells in."),
    tableRange: z.record(z.string(), z.unknown()).describe("The table range specifying which cells of the table to unmerge."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.unmergeTableCells(input),
});

const updateDocumentMarkdown = tool({
  description: "Replaces the body content of a Google Docs tab with rendered Markdown; requires edit permissions. If no tab is specified, the first tab is updated.",
  inputSchema: z.object({
    id: z.string().describe("The unique identifier for the Google Docs document to update. Accepts either a document ID (alphanumeric string, length varies by document age - newer documents typically have 44-character IDs) or a f"),
    tab_id: z.string().describe("Optional tab ID to replace with the rendered Markdown. When omitted, the first tab is updated.").optional(),
    markdown: z.string().describe("Markdown content that will replace the document's entire existing content. Supports standard Markdown features."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateDocumentMarkdown(input),
});

const updateDocumentSectionMarkdown = tool({
  description: "Insert or replace a section of a Google Docs document with rendered Markdown, using start and optional end indices, or append when no start index is provided. A replacement may leave the original content in place while i",
  inputSchema: z.object({
    tab_id: z.string().describe("Optional tab ID to update with the rendered Markdown. When omitted, the first tab is updated.").optional(),
    end_index: z.number().int().describe("Optional one-based end index of the content to replace (exclusive); must be greater than or equal to start_index. If end_index is not provided, the content is inserted at the start_index without repla").optional(),
    document_id: z.string().describe("The unique ID of the Google Docs document to update. This is the alphanumeric string found in the document URL: https://docs.google.com/document/d/{DOCUMENT_ID}/edit. Valid IDs are typically 44 charac"),
    start_index: z.number().int().describe("One-based UTF-16 code unit index where to insert or start replacement. If not provided, content will be appended to the end of the document. Use 1 to insert at the very beginning of the document. To i").optional(),
    markdown_text: z.string().describe("Markdown content to insert or replace in the document section. Large content is automatically split into smaller batches to avoid API limits. Also accepts 'markdown', 'content', 'text', 'body', 'markd"),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateDocumentSectionMarkdown(input),
});

const updateDocumentStyle = tool({
  description: "Tool to update the overall document style, such as page size, margins, and default text direction. Use when you need to modify the global style settings of a Google Document.",
  inputSchema: z.object({
    fields: z.string().describe("A comma-separated list of fields to update (using camelCase API names like 'marginTop', 'pageSize'). Use '*' to automatically update only fields that have values set in document_style. For example: \"p").optional(),
    tab_id: z.string().describe("The ID of the tab to update the style for. If not provided, the first tab is used.").optional(),
    document_id: z.string().describe("The ID of the document to update."),
    document_style: z.record(z.string(), z.unknown()).describe("The DocumentStyle object with the new style settings."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateDocumentStyle(input),
});

const updateExistingDocument = tool({
  description: "Applies a batch of edits to a specified Google Doc, such as inserting, deleting, or formatting text.",
  inputSchema: z.object({
    edit_docs: z.array(z.unknown()).describe("(Required) A list of requests to execute on the document. Each request must be a dict containing exactly ONE of the valid request types listed below. Common request types: replaceAllText, insertText,"),
    document_id: z.string().describe("(Required) The unique identifier of the Google Docs document to be updated."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateExistingDocument(input),
});

const updateTableRowStyle = tool({
  description: "Updates the style of selected rows in a Google Document table, including minimum row height and overflow prevention.",
  inputSchema: z.object({
    documentId: z.string().describe("The ID of the document to update."),
    updateTableRowStyle: z.record(z.string(), z.unknown()).describe("The request body for updating the table row style."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateTableRowStyle(input),
});

const updateTabProperties = tool({
  description: "Updates properties of a document tab such as title, parent tab, index, and icon emoji. Use this action when you need to rename a tab, change its emoji icon, move it within the tab hierarchy, or reorganize tab structure.",
  inputSchema: z.object({
    fields: z.string().describe("A comma-separated list of fields to update (using camelCase API names like 'title', 'parentTabId', 'index', 'iconEmoji'). Use '*' to automatically update only fields that have values set in tab_proper").optional(),
    tab_id: z.string().describe("The ID of the tab to update. Get valid tab IDs from GOOGLEDOCS_GET_DOCUMENT_BY_ID at tabs[].tabProperties.tabId."),
    document_id: z.string().describe("The ID of the document containing the tab to update."),
    tab_properties: z.record(z.string(), z.unknown()).describe("The tab properties to update. Only the fields specified in the 'fields' parameter will be updated."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateTabProperties(input),
});

const uploadDriveFile = tool({
  description: "Upload a file of 5 MiB or less to Google Drive using multipart upload.",
  inputSchema: z.object({
    file: z.record(z.string(), z.unknown()).describe("File content to upload using multipart upload; maximum 5 MiB."),
    name: z.string().describe("Drive filename. Defaults to the uploaded file's name.").optional(),
    fields: z.string().describe("Drive partial-response field selector for the created File resource.").optional(),
    mime_type: z.string().describe("Media MIME type. Defaults to the uploaded file's MIME type or application/octet-stream.").optional(),
    description: z.string().describe("Description to store in the Drive file metadata.").optional(),
    parent_folder_id: z.string().describe("ID of the Drive folder that should contain the uploaded file.").optional(),
    supports_all_drives: z.boolean().describe("Whether the request supports both My Drive and shared drives.").optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.uploadDriveFile(input),
});

/** Only offered while the user has their Google Docs connected. */
export const docsTools = {
  docs_copy_document: copyDocument,
  docs_create_and_populate_table: createAndPopulateTable,
  docs_create_document: createDocument,
  docs_create_document_markdown: createDocumentMarkdown,
  docs_create_drive_file: createDriveFile,
  docs_create_footer: createFooter,
  docs_create_footnote: createFootnote,
  docs_create_header: createHeader,
  docs_create_named_range: createNamedRange,
  docs_create_paragraph_bullets: createParagraphBullets,
  docs_create_tab: createTab,
  docs_delete_content_range: deleteContentRange,
  docs_delete_footer: deleteFooter,
  docs_delete_header: deleteHeader,
  docs_delete_named_range: deleteNamedRange,
  docs_delete_paragraph_bullets: deleteParagraphBullets,
  docs_delete_tab: deleteTab,
  docs_delete_table_column: deleteTableColumn,
  docs_delete_table_row: deleteTableRow,
  docs_export_document_as_pdf: exportDocumentAsPdf,
  docs_get_drive_file_metadata: getDriveFileMetadata,
  docs_get_spreadsheet_values: getSpreadsheetValues,
  docs_get_document_by_id: getDocumentById,
  docs_get_document_end_index: getDocumentEndIndex,
  docs_get_document_plaintext: getDocumentPlaintext,
  docs_insert_image_in_table_cell: insertImageInTableCell,
  docs_insert_inline_image: insertInlineImage,
  docs_insert_page_break: insertPageBreak,
  docs_insert_table: insertTable,
  docs_insert_table_column: insertTableColumn,
  docs_insert_table_row: insertTableRow,
  docs_insert_text: insertText,
  docs_insert_text_in_table_cell: insertTextInTableCell,
  docs_list_drive_item_permissions: listDriveItemPermissions,
  docs_list_spreadsheet_charts: listSpreadsheetCharts,
  docs_replace_all_text: replaceAllText,
  docs_replace_image: replaceImage,
  docs_search_documents: searchDocuments,
  docs_unmerge_table_cells: unmergeTableCells,
  docs_update_document_markdown: updateDocumentMarkdown,
  docs_update_document_section_markdown: updateDocumentSectionMarkdown,
  docs_update_document_style: updateDocumentStyle,
  docs_update_existing_document: updateExistingDocument,
  docs_update_table_row_style: updateTableRowStyle,
  docs_update_tab_properties: updateTabProperties,
  docs_upload_drive_file: uploadDriveFile,
};
