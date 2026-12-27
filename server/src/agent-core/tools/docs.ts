import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { docsAccessSchema } from "./docs-access.ts";

const LONGEST_SUBJECT = 60;
/** More than a person would read on a card. */
const LONGEST_TEXT = 100_000;

export function docsSubjectOf(key: string) {
  return (input: Record<string, unknown>): string | null => {
    const value = input[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
  };
}

const documentId = z.string().trim().min(1).max(200).describe("The ID of the document, from `docs_search_documents`.");
const title = z.string().trim().min(1).max(300);
const tabId = z.string().max(100).optional().describe("The tab of the document. The first one when you leave it out.");
const segmentId = z.string().max(100).optional().describe("The ID of a header, footer or footnote. Leave it out for the text itself.");
/** Counted as Google does, from 1, with a line break as one. */
const index = z.number().int().min(0);
const WHERE = "Look up the numbers with `docs_get_document_by_id` right before, because every change moves them.";
const position = index.describe(`Where it goes, counted in characters from the start of the document. ${WHERE}`);
const range = z
  .object({ startIndex: index, endIndex: index, tabId, segmentId })
  .describe(`From \`startIndex\` up to, and without, \`endIndex\`. ${WHERE}`);
const location = z.object({ index, tabId, segmentId }).describe(`Where it goes. ${WHERE}`);
const cell = z
  .object({ tableStartLocation: z.object({ index, tabId }), rowIndex: z.number().int().min(0), columnIndex: z.number().int().min(0) })
  .describe(`One cell of the table that starts at \`tableStartLocation\`. Rows and columns are counted from 0. ${WHERE}`);
const picture = z.url().max(2_000).describe("The web address of a PNG, JPEG or GIF that everybody can open. Google loads it from there.");
const size = z
  .record(z.string(), z.unknown())
  .optional()
  .describe('The size, such as `{ "width": { "magnitude": 200, "unit": "PT" } }`. As large as the picture is when you leave it out.');
const text = z.string().min(1).max(LONGEST_TEXT);

const copyDocument = tool({
  description: "Copy a Google document, such as a template. Gives the ID of the copy.",
  inputSchema: z.object({ document_id: documentId, title: title.optional().describe("The name of the copy.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.copyDocument(input),
});

const createDocument = tool({
  description: "Create a Google document with plain text in it. For headings, lists or tables use `docs_create_document_markdown`.",
  inputSchema: z.object({ title, text: z.string().max(LONGEST_TEXT).optional().describe("The text. Empty when you leave it out.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createDocument(input),
});

const createDocumentMarkdown = tool({
  description: "Create a Google document from Markdown, with headings, lists, tables and links. Write all of it in one go.",
  inputSchema: z.object({ title, markdown_text: text.describe("The whole document in Markdown.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createDocumentMarkdown(input),
});

const createAndPopulateTable = tool({
  description: "Insert a table with text in its cells into a Google document.",
  inputSchema: z.object({
    documentId,
    rows: z.number().int().min(1).max(20),
    columns: z.number().int().min(1).max(20),
    cellData: z.array(z.array(z.string())).describe("The text of every cell, row by row. As many rows and columns as you say above."),
    index: position.optional(),
    insertAtEndOfSegment: z.boolean().optional().describe("True to put it at the end, in place of `index`."),
    tabId,
    segmentId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createAndPopulateTable(input),
});

const createFooter = tool({
  description: "Add an empty footer to a Google document. Gives its ID, to write into it with `docs_insert_text`.",
  inputSchema: z.object({ document_id: documentId, type: z.enum(["DEFAULT"]) }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createFooter(input),
});

const createFootnote = tool({
  description: "Add an empty footnote to a Google document. Gives its ID, to write into it with `docs_insert_text`.",
  inputSchema: z.object({
    documentId,
    location: location.optional(),
    endOfSegmentLocation: z.object({ tabId }).optional().describe("Give this in place of `location` to put it at the end."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createFootnote(input),
});

const createHeader = tool({
  description: "Add a header to a Google document, with text in it.",
  inputSchema: z.object({ documentId, type: z.enum(["DEFAULT"]), text: z.string().max(2_000).optional() }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createHeader(input),
});

const createParagraphBullets = tool({
  description: "Turn paragraphs of a Google document into a list with bullets, numbers or boxes to tick.",
  inputSchema: z.object({
    document_id: documentId,
    createParagraphBullets: z.object({
      range,
      bulletPreset: z.enum(["BULLET_DISC_CIRCLE_SQUARE", "NUMBERED_DECIMAL_ALPHA_ROMAN", "BULLET_CHECKBOX"]),
    }),
    tabId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createParagraphBullets(input),
});

const tabProperties = z.object({
  title: title.optional(),
  iconEmoji: z.string().max(20).optional(),
  index: z.number().int().min(0).optional().describe("Its place among the tabs, from 0."),
  parentTabId: z.string().max(100).optional().describe("The tab that it stands under."),
});

const createTab = tool({
  description: "Add a tab to a Google document.",
  inputSchema: z.object({ document_id: documentId, tab_properties: tabProperties.optional() }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.createTab(input),
});

const deleteContentRange = tool({
  description: "Delete a part of the text of a Google document.",
  inputSchema: z.object({ document_id: documentId, range: range.describe(`What to delete, without the last line break of the document. ${WHERE}`) }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteContentRange(input),
});

const deleteFooter = tool({
  description: "Delete a footer of a Google document.",
  inputSchema: z.object({ document_id: documentId, footer_id: z.string().min(1).max(100).describe("From `docs_get_document_by_id`."), tab_id: tabId }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteFooter(input),
});

const deleteHeader = tool({
  description: "Delete a header of a Google document.",
  inputSchema: z.object({ document_id: documentId, header_id: z.string().min(1).max(100).describe("From `docs_get_document_by_id`."), tab_id: tabId }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteHeader(input),
});

const deleteParagraphBullets = tool({
  description: "Take the bullets or numbers off a list in a Google document. The text stays.",
  inputSchema: z.object({ document_id: documentId, range, tab_id: tabId }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteParagraphBullets(input),
});

const deleteTab = tool({
  description: "Delete a tab of a Google document, with all that is in it and the tabs under it. It cannot be brought back.",
  inputSchema: z.object({ document_id: documentId, tab_id: z.string().min(1).max(100).describe("From `docs_get_document_by_id` with `includeTabsContent`.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteTab(input),
});

const deleteTableColumn = tool({
  description: "Delete a column of a table in a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    requests: z.array(z.object({ deleteTableColumn: z.object({ tableCellLocation: cell }) })).min(1).max(1),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteTableColumn(input),
});

const deleteTableRow = tool({
  description: "Delete a row of a table in a Google document.",
  inputSchema: z.object({ documentId, tableCellLocation: cell }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.deleteTableRow(input),
});

const exportDocumentAsPdf = tool({
  description: "Gives you what a Google document says when it is a PDF, page by page. Use it only when the pages matter, and `docs_get_document_plaintext` otherwise. It does not give the user a file: for that, tell them to open the document and choose File, Download, PDF.",
  inputSchema: z.object({ file_id: documentId, filename: title.optional().describe("The name of the file, such as `report.pdf`.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.exportDocumentAsPdf(input),
});

const getDriveFileMetadata = tool({
  description: "Get details of a Google document, such as its name, owner, link and when it was changed.",
  inputSchema: z.object({ fileId: documentId, fields: z.string().max(500).optional().describe("Such as `id,name,modifiedTime,webViewLink`.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDriveFileMetadata(input),
});

const getDocumentById = tool({
  description: "Get a Google document with its structure: the numbers of every piece of text, and its tables, headers, footers and tabs. To only read it use `docs_get_document_plaintext`.",
  inputSchema: z.object({ id: documentId, includeTabsContent: z.boolean().optional().describe("True for the text of all tabs. Otherwise only the first one is there.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDocumentById(input),
});

const getDocumentEndIndex = tool({
  description: "Find out where a Google document ends, and where its paragraphs begin, before you insert text.",
  inputSchema: z.object({ document_id: documentId, tab_id: tabId, segment_id: segmentId }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDocumentEndIndex(input),
});

const getDocumentPlaintext = tool({
  description: "Read the text of a Google document, with its lists and tables.",
  inputSchema: z.object({
    document_id: documentId,
    include_tabs_content: z.boolean().optional().describe("True to read all tabs and not only the first one."),
    tab_ids: z.array(z.string().max(100)).max(50).optional().describe("Only these tabs, together with `include_tabs_content`."),
    include_tables: z.boolean().optional(),
    include_headers: z.boolean().optional(),
    include_footers: z.boolean().optional(),
    include_footnotes: z.boolean().optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.getDocumentPlaintext(input),
});

const insertImageInTableCell = tool({
  description: "Insert a picture into a cell of a table in a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    uri: picture,
    table_cell_location: z.record(z.string(), z.unknown()).describe("Where the table starts, and the row and column of the cell from 0."),
    cell_content_index: z.number().int().min(0).describe("Where in the cell it goes. 0 for the start."),
    object_size: size,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertImageInTableCell(input),
});

const insertInlineImage = tool({
  description: "Insert a picture from a web address into a Google document.",
  inputSchema: z.object({ documentId, uri: picture, location, objectSize: size }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertInlineImage(input),
});

const insertPageBreak = tool({
  description: "Insert a page break into a Google document, so that what follows starts on a new page.",
  inputSchema: z.object({
    documentId,
    insertPageBreak: z.unknown().describe(`Where it goes: \`{ "location": { "index": 25 } }\`, or \`{ "endOfSegmentLocation": {} }\` for the end. ${WHERE}`),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertPageBreak(input),
});

const insertTable = tool({
  description: "Insert an empty table into a Google document. For one with text in it use `docs_create_and_populate_table`.",
  inputSchema: z.object({
    documentId,
    rows: z.number().int().min(1).max(100),
    columns: z.number().int().min(1).max(20),
    index: position.optional(),
    insertAtEndOfSegment: z.boolean().optional().describe("True to put it at the end, in place of `index`."),
    tabId,
    segmentId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTable(input),
});

const insertTableColumn = tool({
  description: "Insert empty columns into a table in a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    requests: z.array(z.object({ insertTableColumn: z.object({ tableCellLocation: cell, insertRight: z.boolean() }) })).min(1).max(20),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTableColumn(input),
});

const insertTableRow = tool({
  description: "Insert empty rows into a table in a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    requests: z.array(z.object({ insertTableRow: z.object({ tableCellLocation: cell, insertBelow: z.boolean() }) })).min(1).max(20),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTableRow(input),
});

const insertText = tool({
  description: "Insert text into a Google document, at its end or at a place in it. Give either `append_to_end` or `insertion_index`.",
  inputSchema: z.object({
    document_id: documentId,
    text_to_insert: text,
    append_to_end: z.boolean().optional().describe("True to add it at the end, which is best when the place does not matter."),
    insertion_index: position.optional(),
    tab_id: tabId,
    segment_id: segmentId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertText(input),
});

const insertTextInTableCell = tool({
  description: "Write text into an empty cell of a table in a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    text,
    table_start_index: index.describe(`Where the table starts. ${WHERE}`),
    row_index: z.number().int().min(0).describe("From 0."),
    column_index: z.number().int().min(0).describe("From 0."),
    tabId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.insertTextInTableCell(input),
});

const listDriveItemPermissions = tool({
  description: "See who can open or edit a Google document.",
  inputSchema: z.object({ fileId: documentId, fields: z.string().max(500).optional().describe("Such as `permissions(id,type,role,emailAddress)`.") }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.listDriveItemPermissions(input),
});

const replaceAllText = tool({
  description: "Find and replace words everywhere in a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    find_text: z.string().min(1).max(5_000),
    replace_text: z.string().max(LONGEST_TEXT).describe("What takes its place. Empty to delete it."),
    match_case: z.boolean().optional().describe("True to tell small and capital letters apart."),
    search_by_regex: z.boolean().optional().describe("True when `find_text` is a regular expression."),
    tab_ids: z.array(z.string().max(100)).max(50).optional().describe("Only in these tabs."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.replaceAllText(input),
});

const replaceImage = tool({
  description: "Replace a picture in a Google document with another one from a web address.",
  inputSchema: z.object({
    document_id: documentId,
    replace_image: z.object({
      imageObjectId: z.string().min(1).max(200).describe("The ID of the picture, from `docs_get_document_by_id`."),
      uri: picture,
      imageReplaceMethod: z.enum(["CENTER_CROP"]).optional(),
    }),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.replaceImage(input),
});

const searchDocuments = tool({
  description: "Search the user's Google documents by name, content or date. Gives their names and IDs.",
  inputSchema: z.object({
    query: z
      .string()
      .max(1_000)
      .optional()
      .describe("Plain words, or a Drive query such as `name contains 'report'`. All documents when you leave it out."),
    order_by: z.string().max(100).optional().describe("Such as `modifiedTime desc` or `name`."),
    max_results: z.number().int().min(1).max(100).optional().describe("10 when you leave it out."),
    page_token: z.string().max(2_000).optional().describe("The next_page_token of the page before, to go on from there."),
    created_after: z.string().max(40).optional().describe("RFC 3339 time, such as 2026-12-01T00:00:00Z."),
    modified_after: z.string().max(40).optional().describe("RFC 3339 time, such as 2026-12-01T00:00:00Z."),
    shared_with_me: z.boolean().optional().describe("True for only those that others have shared."),
    starred_only: z.boolean().optional(),
    include_trashed: z.boolean().optional(),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.searchDocuments(input),
});

const updateDocumentMarkdown = tool({
  description: "Write a Google document anew: Markdown takes the place of everything that is in it. To change only a part use another tool.",
  inputSchema: z.object({ id: documentId, markdown: text.describe("The whole new text in Markdown."), tab_id: tabId }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateDocumentMarkdown(input),
});

const updateDocumentSectionMarkdown = tool({
  description: "Insert Markdown into a Google document, add it at the end, or replace a part of the text with it.",
  inputSchema: z.object({
    document_id: documentId,
    markdown_text: text,
    start_index: index.optional().describe(`Where it goes, from 1. At the end when you leave it out. ${WHERE}`),
    end_index: index.optional().describe("Only to replace text: up to where, without this one."),
    tab_id: tabId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateDocumentSectionMarkdown(input),
});

const updateDocumentStyle = tool({
  description: "Change the margins, the page size or the background of a Google document.",
  inputSchema: z.object({
    document_id: documentId,
    document_style: z.record(z.string(), z.unknown()).describe('Such as `{ "marginTop": { "magnitude": 72, "unit": "PT" } }`. Also marginBottom, marginLeft, marginRight, pageSize and background.'),
    fields: z.string().max(500).optional().describe("The names of what you change, such as `marginTop,pageSize`."),
    tab_id: tabId,
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateDocumentStyle(input),
});

const updateExistingDocument = tool({
  description: "Format text in a Google document, such as bold, colour, size, headings or links, and make several other changes at once.",
  inputSchema: z.object({
    document_id: documentId,
    edit_docs: z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .max(50)
      .describe(
        `Requests of the Google Docs API, one name in each, such as \`{ "updateTextStyle": { "range": { "startIndex": 1, "endIndex": 6 }, "textStyle": { "bold": true }, "fields": "bold" } }\` or \`{ "updateParagraphStyle": { "range": { "startIndex": 1, "endIndex": 6 }, "paragraphStyle": { "namedStyleType": "HEADING_1" }, "fields": "namedStyleType" } }\`. ${WHERE}`,
      ),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateExistingDocument(input),
});

const updateTabProperties = tool({
  description: "Rename or move a tab of a Google document, or change its icon.",
  inputSchema: z.object({
    document_id: documentId,
    tab_id: z.string().min(1).max(100).describe("From `docs_get_document_by_id` with `includeTabsContent`."),
    tab_properties: tabProperties,
    fields: z.string().max(200).optional().describe("The names of what you change, such as `title`."),
  }),
  contextSchema: docsAccessSchema,
  execute: (input, { context }) => context.updateTabProperties(input),
});

/** Only offered while the user has their Google Docs connected. */
export const docsTools = {
  docs_copy_document: copyDocument,
  docs_create_and_populate_table: createAndPopulateTable,
  docs_create_document: createDocument,
  docs_create_document_markdown: createDocumentMarkdown,
  docs_create_footer: createFooter,
  docs_create_footnote: createFootnote,
  docs_create_header: createHeader,
  docs_create_paragraph_bullets: createParagraphBullets,
  docs_create_tab: createTab,
  docs_delete_content_range: deleteContentRange,
  docs_delete_footer: deleteFooter,
  docs_delete_header: deleteHeader,
  docs_delete_paragraph_bullets: deleteParagraphBullets,
  docs_delete_tab: deleteTab,
  docs_delete_table_column: deleteTableColumn,
  docs_delete_table_row: deleteTableRow,
  docs_export_document_as_pdf: exportDocumentAsPdf,
  docs_get_drive_file_metadata: getDriveFileMetadata,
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
  docs_replace_all_text: replaceAllText,
  docs_replace_image: replaceImage,
  docs_search_documents: searchDocuments,
  docs_update_document_markdown: updateDocumentMarkdown,
  docs_update_document_section_markdown: updateDocumentSectionMarkdown,
  docs_update_document_style: updateDocumentStyle,
  docs_update_existing_document: updateExistingDocument,
  docs_update_tab_properties: updateTabProperties,
};
