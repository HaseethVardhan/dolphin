import { ConnectorError } from "../../connectors/connector-error.ts";
import { loadedBy } from "../loads.ts";
import type { Action } from "../policy.ts";
import { ownerWarning, PLACE_FIELDS } from "./file.ts";
import { asInput, type CardContext, type Description, type Detail, type Facts, find, type Input, listOf, lookUp, NOT_FOUND, numberOf, plain, seek, textOf } from "./values.ts";

/** What each change is, the way the user would say it. */
export const CHANGES: Record<string, string> = {
  docs_create_and_populate_table: "Add a table",
  docs_create_footer: "Add a footer",
  docs_create_footnote: "Add a footnote",
  docs_create_header: "Add a header",
  docs_create_paragraph_bullets: "Make a list",
  docs_create_tab: "Add a tab",
  docs_delete_paragraph_bullets: "Take the bullets off a list",
  docs_insert_image_in_table_cell: "Add a picture to a table",
  docs_insert_inline_image: "Add a picture",
  docs_insert_page_break: "Start a new page",
  docs_insert_table: "Add a table",
  docs_insert_table_column: "Add a column to a table",
  docs_insert_table_row: "Add a row to a table",
  docs_insert_text: "Add text",
  docs_insert_text_in_table_cell: "Write into a table",
  docs_replace_all_text: "Replace words",
  docs_replace_image: "Replace a picture",
  docs_update_document_markdown: "Write it anew",
  docs_update_document_section_markdown: "Add or replace a part",
  docs_update_document_style: "Change the page layout",
  docs_update_existing_document: "Several changes",
  docs_update_tab_properties: "Rename or move a tab",
  docs_delete_content_range: "Delete text",
  docs_delete_footer: "Delete the footer",
  docs_delete_header: "Delete the header",
  docs_delete_tab: "Delete a tab",
  docs_delete_table_column: "Delete a column of a table",
  docs_delete_table_row: "Delete a row of a table",
  sheets_add_sheet: "Add a tab",
  sheets_append_dimension: "Add empty rows or columns at the end",
  sheets_append_values: "Add rows",
  sheets_auto_resize_dimensions: "Fit the width or height",
  sheets_batch_update_values: "Write into cells",
  sheets_clear_basic_filter: "Take the filter off",
  sheets_create_chart: "Add a chart",
  sheets_create_column: "Add an empty column",
  sheets_create_row: "Add an empty row",
  sheets_find_replace: "Replace words",
  sheets_format_cell: "Change how cells look",
  sheets_insert_dimension: "Add empty rows or columns",
  sheets_move_chart: "Move a chart",
  sheets_mutate_conditional_format_rules: "Change the rules for colours",
  sheets_set_basic_filter: "Set a filter",
  sheets_set_data_validation_rule: "Set what can be entered",
  sheets_sort_range: "Sort",
  sheets_update_chart: "Change a chart",
  sheets_update_dimension_properties: "Hide, show or resize rows or columns",
  sheets_update_sheet_properties: "Rename, hide or move a tab",
  sheets_update_spreadsheet_properties: "Change the name or settings",
  sheets_update_values: "Write into cells",
  sheets_upsert_rows: "Update rows, and add those that are missing",
  sheets_copy_sheet_to: "Copy a tab into another spreadsheet",
  sheets_move_spreadsheet_to_folder: "Move it to another folder",
  sheets_batch_clear_values: "Empty cells",
  sheets_clear_values: "Empty cells",
  sheets_delete_chart: "Delete a chart",
  sheets_delete_dimension: "Delete rows or columns",
  sheets_delete_sheet: "Delete a tab",
};

/** The document or spreadsheet that a call changes. */
export function targetOf(input: unknown): string | null {
  const values = asInput(input);
  return textOf(values.document_id) ?? textOf(values.documentId) ?? textOf(values.spreadsheet_id) ?? textOf(values.spreadsheetId) ?? textOf(values.id);
}

export async function describeDocument(tool: string, input: Input, action: Action, context: CardContext): Promise<Description> {
  const { plugins } = context;
  const isSheet = action.app === "google_sheets";
  const isNew = action.id === "create";
  const read = isSheet ? plugins.sheets?.getDriveFileMetadata : plugins.docs?.getDriveFileMetadata;
  const factsOf = (id: string | null) => (id ? lookUp(read?.({ fileId: id, fields: PLACE_FIELDS, supportsAllDrives: true })) : null);
  const id = targetOf(input);
  const placeId = textOf(input.destination_spreadsheet_id) ?? textOf(input.destination_folder_id) ?? textOf(input.folder_id);
  const [facts, place, about] = await Promise.all([factsOf(id), factsOf(placeId), isSheet ? aboutCells(tool, input, context) : aboutText(tool, input, context)]);
  const name = id && (find(facts, "name") ?? NOT_FOUND);
  const newName = nameIn(input);
  const pages = loadedBy(input);
  const isFormula = pages.some((page) => !/^https?:/i.test(page));
  return {
    details: [
      { label: isSheet ? "Spreadsheet" : "Document", value: name || newName },
      { label: "Belongs to", value: ownerWarning(facts, "") && (find(asInput(listOf(seek(facts, "owners"))[0]), "emailAddress") ?? "Somebody else") },
      { label: isNew && name ? "New name" : "Name", value: name ? newName : null },
      { label: "Change", value: isNew ? null : (CHANGES[tool] ?? null) },
      ...about.details,
      { label: "Into", value: placeId ? (find(place, "name") ?? NOT_FOUND) : textOf(input.folder_name) },
      { label: isFormula ? "Opens" : "Picture", value: pages.join("\n"), isWhole: true },
    ],
    text: about.text,
    warnings: [
      ownerWarning(place, textOf(input.destination_spreadsheet_id) ? "spreadsheet" : "folder"),
      isFormula && "A formula in it opens a web page or another file, and can send what is in the sheet there.",
      ...(about.warnings ?? []),
    ],
    hint: action.id === "edit" ? "Your approval also covers other edits to it in this reply." : isNew ? "Your approval also covers filling it in." : null,
  };
}

function nameIn(input: Input): string | null {
  const properties = asInput(input.updateSheetProperties).properties ?? input.properties ?? input.tab_properties;
  return textOf(input.title) ?? textOf(asInput(properties).title);
}

type About = Pick<Description, "text" | "warnings"> & { details: Detail[] };

// --- Spreadsheets ---

async function aboutCells(tool: string, input: Input, { plugins }: CardContext): Promise<About> {
  const { range } = input;
  const area = asInput(typeof range === "object" ? range : (asInput(input.filter).range ?? asInput(input.insert_dimension).range));
  const properties = asInput(asInput(input.updateSheetProperties).properties);
  const tabId = [input.sheet_id, input.sheetId, input.worksheet_id, area.sheetId, properties.sheetId, input.target_sheet_id].map(numberOf).find((one) => one !== null);
  const tab = textOf(input.sheetName) ?? textOf(input.sheet_name) ?? (tabId === undefined ? null : await nameOfTab(targetOf(input), tabId, plugins));
  if (tool === "sheets_delete_sheet" && !tab) throw notFound("that tab");
  const ranges = [range, input.data_range, input.source_range_a1, ...listOf(input.ranges), ...listOf(input.data).map((part) => asInput(part).range)].flatMap((one) => textOf(one) ?? []);
  const rule = asInput(input.properties);
  return {
    details: [
      { label: "Tab", value: input.allSheets === true ? "All of them" : (tab ?? (tabId === undefined ? null : `Number ${tabId}`)) },
      { label: "Cells", value: [...ranges, cellsIn(area) ?? cellsIn(input)].filter(Boolean).join(", "), isWhole: true },
      linesOf(input.dimension ? input : area),
      { label: "How many", value: numberOf(input.length) === null ? null : `${input.length} ${input.dimension === "COLUMNS" ? "columns" : "rows"}` },
      { label: "Find", value: textOf(input.find) },
      { label: "Replace with", value: input.replace === "" ? "Nothing" : textOf(input.replace) },
      { label: "Pattern", value: input.searchByRegex === true ? "Yes, so it can fit more than these words" : null },
      { label: "Rule", value: ruleIn(input) },
      { label: "Sorted by", value: sortIn(input.sortSpecs) },
      { label: "Hidden", value: yesOrNo(input.hidden_by_user ?? properties.hidden) },
      { label: "Settings", value: tool === "sheets_update_spreadsheet_properties" ? settingsIn(rule) : null },
    ],
    text: writtenIn(input),
  };
}

async function nameOfTab(spreadsheetId: string | null, tabId: number, { sheets }: CardContext["plugins"]): Promise<string | null> {
  const facts = await lookUp(sheets?.getSpreadsheetInfo({ spreadsheet_id: spreadsheetId }));
  const tab = listOf(seek(facts, "sheets")).map((sheet) => asInput(asInput(sheet).properties)).find(({ sheetId }) => sheetId === tabId);
  return find(tab ?? null, "title");
}

/** `A`, `B` up to `Z`, `AA`. */
function columnOf(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : columnOf(Math.floor(index / 26) - 1) + columnOf(index % 26);
}

/** Rows and columns as people count them. The app counts from 0, and the last one is not a part of it. */
function linesOf({ dimension, start_index: start, startIndex = start, end_index: end, endIndex = end }: Input): Detail {
  const [from, to] = [numberOf(startIndex), numberOf(endIndex)];
  const isRows = dimension !== "COLUMNS";
  const nameOf = (index: number) => (isRows ? String(index + 1) : columnOf(index));
  const value = from === null || to === null ? null : to - from <= 1 ? nameOf(from) : `${nameOf(from)} to ${nameOf(to - 1)}`;
  return { label: isRows ? "Rows" : "Columns", value: dimension ? value : null };
}

/** `A1:C10` from the numbers of rows and columns. */
function cellsIn({ startRowIndex, start_row_index = startRowIndex, endRowIndex, end_row_index = endRowIndex, ...columns }: Input): string | null {
  const [top, bottom] = [numberOf(start_row_index), numberOf(end_row_index)];
  const [left, right] = [numberOf(columns.start_column_index ?? columns.startColumnIndex), numberOf(columns.end_column_index ?? columns.endColumnIndex)];
  if ([top, bottom, left, right].every((one) => one === null)) return null;
  const from = `${columnOf(left ?? 0)}${(top ?? 0) + 1}`;
  return `${from}:${right === null ? "" : columnOf(right - 1)}${bottom ?? ""}`;
}

function ruleIn({ mode, operation, validation_type, values, condition_values, formula }: Input): string | null {
  if (mode === "CLEAR") return "Taken away";
  const words = [...listOf(values), ...listOf(condition_values), formula].flatMap((one) => textOf(one) ?? []).join(", ");
  const kind = textOf(validation_type) ?? { ADD: "A new one", UPDATE: "Changed", DELETE: "Taken away", MOVE: "In another place" }[String(operation)] ?? null;
  return [kind?.replaceAll("_", " ").toLowerCase(), words].filter(Boolean).join(": ").replace(/^./, (first) => first.toUpperCase()) || null;
}

function sortIn(specs: unknown): string | null {
  const parts = listOf(specs).map(asInput).flatMap(({ dimensionIndex, sortOrder }) => {
    const index = numberOf(dimensionIndex);
    return index === null ? [] : [`${columnOf(index)}${sortOrder === "DESCENDING" ? ", from the largest" : ""}`];
  });
  return parts.join(", then ") || null;
}

function settingsIn({ title: _name, ...settings }: Input): string | null {
  return Object.entries(settings).map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`).join(", ") || null;
}

function yesOrNo(value: unknown): string | null {
  return typeof value === "boolean" ? (value ? "Yes" : "No") : null;
}

// --- Documents ---

async function aboutText(tool: string, input: Input, { plugins }: CardContext): Promise<About> {
  const goes = await whatGoes(tool, input, plugins);
  const size = numberOf(input.rows) !== null && numberOf(input.columns) !== null ? `${input.rows} rows, ${input.columns} columns` : null;
  const isEmptied = tool === "docs_update_document_markdown";
  const isReplacing = tool === "docs_update_document_section_markdown" && goes !== null;
  return {
    details: [
      { label: "Size", value: size },
      { label: "Find", value: textOf(input.find_text) },
      { label: "Replace with", value: input.replace_text === "" ? "Nothing" : textOf(input.replace_text) },
      { label: "Pattern", value: input.search_by_regex === true ? "Yes, so it can fit more than these words" : null },
      { label: "In place of", value: isReplacing ? goes : null },
      { label: "Icon", value: textOf(asInput(input.tab_properties).iconEmoji) },
    ],
    text: isReplacing ? writtenIn(input) : (goes ?? writtenIn(input)),
    warnings: [isEmptied && "This takes the place of everything that is in it now.", tool === "docs_delete_tab" && "A deleted tab cannot be brought back."],
  };
}

/** The words that are deleted. Null when none are. Nobody can agree to what cannot be looked up. */
async function whatGoes(tool: string, input: Input, { docs }: CardContext["plugins"]): Promise<string | null> {
  const isDeleting = /^docs_delete_(?!paragraph_bullets)/.test(tool);
  const isReplacing = tool === "docs_update_document_section_markdown" && numberOf(input.end_index) !== null;
  const edits = tool === "docs_update_existing_document" ? listOf(input.edit_docs).map(asInput) : [];
  if (!isDeleting && !isReplacing && edits.length === 0) return null;

  const place = asInput(input.range);
  const tabId = textOf(input.tab_id) ?? textOf(place.tabId);
  const needsDocument = isDeleting || isReplacing || edits.some((edit) => "deleteContentRange" in edit);
  const document = needsDocument ? await lookUp(docs?.getDocumentById({ id: targetOf(input), ...(tabId && { includeTabsContent: true }) })) : null;
  const part = tabId ? tabIn(document, tabId) : document;
  if (edits.length > 0) return edits.map((edit) => editAsWords(edit, part)).join("\n");
  const words = wordsAt(tool, input, part);
  if (words === null) throw notFound("what would be deleted");
  return words.trim() || "Nothing is written there.";
}

/** The text itself, or a header, footer or footnote, which all count from their own start. */
function segmentOf(part: Facts, id: unknown): unknown {
  if (!textOf(id)) return seek(part, "body");
  return ["headers", "footers", "footnotes"].map((kind) => asInput(seek(part, kind))[String(id)]).find((segment) => segment !== undefined);
}

function wordsAt(tool: string, input: Input, part: Facts): string | null {
  if (!part) return null;
  switch (tool) {
    case "docs_delete_content_range":
      return between(part, asInput(input.range));
    case "docs_update_document_section_markdown":
      return between(part, { startIndex: input.start_index, endIndex: input.end_index });
    case "docs_delete_tab": {
      const title = find(asInput(part.tabProperties), "title");
      return [title, allText(part.documentTab)].filter(Boolean).join("\n\n");
    }
    case "docs_delete_header":
    case "docs_delete_footer": {
      const found = segmentOf(part, input.header_id ?? input.footer_id);
      return found ? allText(found) : null;
    }
    default:
      return tableWords(tool, input, part);
  }
}

/** The words of one row or column of a table. */
function tableWords(tool: string, input: Input, part: Facts): string | null {
  const [request] = listOf(input.requests).map(asInput);
  const location = asInput(input.tableCellLocation ?? asInput(request?.deleteTableColumn ?? request).tableCellLocation);
  const table = tableAt(segmentOf(part, null), numberOf(asInput(location.tableStartLocation).index));
  const [row, column] = [numberOf(location.rowIndex) ?? 0, numberOf(location.columnIndex) ?? 0];
  const rows = listOf(table?.tableRows).map((one) => listOf(asInput(one).tableCells));
  const cells = tool === "docs_delete_table_row" ? rows[row] : rows.map((one) => one[column]);
  return cells && cells.length > 0 ? cells.map((cell) => allText(cell).trim()).join("  ·  ") : null;
}

function tableAt(node: unknown, index: number | null): Input | null {
  if (typeof node !== "object" || node === null) return null;
  const { startIndex, table } = node as Input;
  if (table && startIndex === index) return asInput(table);
  for (const value of Object.values(node)) {
    const found = tableAt(value, index);
    if (found) return found;
  }
  return null;
}

function tabIn(node: unknown, id: string): Facts {
  if (typeof node !== "object" || node === null) return null;
  if (asInput((node as Input).tabProperties).tabId === id) return node as Input;
  for (const value of Object.values(node)) {
    const found = tabIn(value, id);
    if (found) return found;
  }
  return null;
}

/** All text in a part of a document, in the order in which it stands there. */
function allText(node: unknown): string {
  return runsIn(node).map(({ words }) => words).join("");
}

function between(part: Facts, { startIndex, endIndex, segmentId }: Input): string | null {
  const [from, to] = [numberOf(startIndex) ?? 0, numberOf(endIndex)];
  const segment = segmentOf(part, segmentId);
  if (to === null || !segment) return null;
  return runsIn(segment).map(({ start, words }) => words.slice(Math.max(0, from - start), Math.max(0, to - start))).join("");
}

function runsIn(node: unknown): { start: number; words: string }[] {
  if (typeof node !== "object" || node === null) return [];
  const { startIndex, textRun } = node as Input;
  const words = asInput(textRun).content;
  if (typeof words === "string") return [{ start: numberOf(startIndex) ?? 0, words }];
  return Object.values(node).flatMap(runsIn);
}

const LONGEST_EDIT = 1_000;

/** Google names each edit after what it does, as `insertText`. */
function editAsWords(edit: Input, part: Facts): string {
  return Object.entries(edit)
    .map(([name, value]) => {
      const what = name.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (first) => first.toUpperCase());
      const words = name === "deleteContentRange" ? between(part, asInput(asInput(value).range)) : textOf(asInput(value).text);
      return `${what}: ${(words ?? JSON.stringify(value)).slice(0, LONGEST_EDIT)}`;
    })
    .join("\n");
}

function notFound(what: string): ConnectorError {
  return new ConnectorError("not_found", `It could not be looked up what is there, so the user was not asked. Read the file again, and make sure that ${what} is in it.`);
}

/** What will stand in the document, or in the cells. */
function writtenIn(input: Input): string | null {
  const words = textOf(input.text_to_insert) ?? textOf(input.markdown_text) ?? textOf(input.markdown) ?? textOf(input.text);
  if (words) return words;
  const tables = [input.headers && [input.headers], input.values, input.rows, input.cellData, ...listOf(input.data).map((part) => asInput(part).values)];
  const rows = tables.flatMap(listOf).map((row) => {
    const cells = Array.isArray(row) ? row : typeof row === "object" && row !== null ? Object.values(row) : [row];
    return cells.map((cell) => plain(String(cell ?? ""))).join("  ·  ");
  });
  return rows.length > 0 ? rows.join("\n") : null;
}
