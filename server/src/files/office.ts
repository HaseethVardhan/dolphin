import { strFromU8, unzipSync } from "fflate";

/** Unpacked. A small file can be made to unpack into more than the server has room for. */
const MOST_UNPACKED = 40 * 1024 * 1024;
/** A cell far to the right would otherwise be led up to by thousands of empty ones. */
const MOST_COLUMNS = 256;
/**
 * Many times what is kept of a spreadsheet. Its cells can all show the same long text, and a file of
 * 10 KB could otherwise fill the memory of the server.
 */
const MOST_CELL_TEXT = 2_000_000;
const DAY_MS = 86_400_000;
/** Day 0 of a spreadsheet, and what the old ones from a Mac are ahead. */
const FIRST_DAY = Date.UTC(1899, 11, 30);
const MAC_DAYS = 1_462;

/** What is unpacked is more than we take. */
export class TooMuchInside extends Error {}

type Parts = Record<string, string>;

export function textOfDocument(bytes: Uint8Array): string {
  const xml = unpack(bytes, (name) => name === "word/document.xml")["word/document.xml"] ?? "";
  let text = "";
  let isInText = false;
  let isInRun = false;
  let cells = 0;
  for (const { type, name, value } of readXml(xml)) {
    if (type === "text") {
      if (isInText) text += value;
    } else if (name === "t") {
      isInText = type === "open";
    } else if (name === "r") {
      isInRun = type === "open";
    } else if (name === "tc") {
      cells += type === "open" ? 1 : -1;
      if (type === "close") text = `${text.trimEnd()} | `;
    } else if (type === "close" && name === "tr") {
      text += "\n";
    } else if (type === "close" && name === "p") {
      text += cells > 0 ? " " : "\n";
    } else if (type === "open" && isInRun && (name === "br" || name === "tab")) {
      text += name === "br" ? "\n" : "\t";
    }
  }
  return text;
}

export function textOfSlides(bytes: Uint8Array): string {
  const slides = Object.entries(unpack(bytes, (name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)))
    .map(([name, xml]) => ({ number: Number(/\d+/.exec(name)?.[0]), xml }))
    .sort((a, b) => a.number - b.number);
  return slides
    .map(({ xml }, index) => {
      let text = "";
      let isInText = false;
      for (const { type, name, value } of readXml(xml)) {
        if (type === "text") text += isInText ? value : "";
        else if (name === "t") isInText = type === "open";
        else if (name === "br" || (name === "p" && type === "close")) text += "\n";
      }
      return `[Slide ${index + 1}]\n${text.trim()}`;
    })
    .join("\n\n");
}

/** One line for each row, with a bar between the cells. A formula shows what it came to. */
export function textOfSpreadsheet(bytes: Uint8Array): string {
  const parts = unpack(bytes, (name) =>
    /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(name),
  );
  const strings = sharedStringsOf(parts["xl/sharedStrings.xml"] ?? "");
  const clockStyles = clockStylesOf(parts["xl/styles.xml"] ?? "");
  const files = new Map<string, string>();
  for (const { name, attributes } of tags(parts["xl/_rels/workbook.xml.rels"])) {
    if (name === "Relationship") files.set(attributes.Id ?? "", (attributes.Target ?? "").replace(/^\/?(?:xl\/)?/, "xl/"));
  }

  const sheets: string[] = [];
  let firstDay = FIRST_DAY;
  let room = MOST_CELL_TEXT;
  for (const { name, attributes } of tags(parts["xl/workbook.xml"])) {
    if (name === "workbookPr" && /^(?:1|true)$/.test(attributes.date1904 ?? "")) firstDay += MAC_DAYS * DAY_MS;
    if (name !== "sheet") continue;
    if (room <= 0) break;
    const file = files.get(attributes.id ?? "") ?? "";
    const xml = parts[file];
    if (xml === undefined) continue;
    delete parts[file];
    const show = (value: string, type: string | undefined, style: string | undefined) => {
      if (type === "s") return strings[Number(value)] ?? "";
      if (type === "b") return value === "1" ? "TRUE" : "FALSE";
      const isNumber = (type === undefined || type === "n") && value !== "";
      const clock = isNumber && clockStyles.get(Number(style ?? 0));
      return clock ? toClock(Number(value), clock, firstDay) : value;
    };
    const rows = rowsOf(xml, show, room);
    room -= rows.reduce((length, row) => length + row.length, 0);
    sheets.push(`[Sheet: ${attributes.name ?? ""}]\n${rows.join("\n")}`);
  }
  return sheets.join("\n\n");
}

function rowsOf(
  xml: string,
  show: (value: string, type: string | undefined, style: string | undefined) => string,
  room: number,
): string[] {
  const rows: string[] = [];
  let row: string[] = [];
  let cell: Record<string, string> = {};
  let value = "";
  let isInValue = false;
  for (const token of readXml(xml)) {
    const { type, name } = token;
    if (type === "text") {
      if (isInValue) value += token.value;
    } else if (name === "v" || name === "t") {
      isInValue = type === "open";
    } else if (name === "c" && type === "open") {
      cell = token.attributes;
      value = "";
    } else if (name === "c") {
      const column = columnOf(cell.r) ?? row.length;
      if (column < MOST_COLUMNS && value !== "") {
        while (row.length < column) row.push("");
        row[column] = show(value, cell.t, cell.s).slice(0, room).replace(/(?<!\s)\s*\n\s*/g, " ");
        room -= row[column].length;
      }
    } else if (name === "row" && type === "close") {
      if (row.length > 0) rows.push(row.join(" | "));
      row = [];
      if (room <= 0) break;
    }
  }
  return rows;
}

/** Counts from 0, so that C7 is 2. */
function columnOf(place: string | undefined): number | null {
  const letters = /^[A-Z]{1,3}/.exec(place ?? "")?.[0];
  if (!letters) return null;
  return [...letters].reduce((column, letter) => column * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function sharedStringsOf(xml: string): string[] {
  const strings: string[] = [];
  let text = "";
  let isInText = false;
  let isInReading = false;
  for (const { type, name, value } of readXml(xml)) {
    if (type === "text") text += isInText && !isInReading ? value : "";
    else if (name === "t") isInText = type === "open";
    // How a Japanese word is read aloud, which stands beside the word itself.
    else if (name === "rPh") isInReading = type === "open";
    else if (name === "si" && type === "open") text = "";
    else if (name === "si") strings.push(text);
  }
  return strings;
}

/** `length` is how long something took, which can be more than a day. */
type Clock = "date" | "time" | "length";

/** Dates and times are stored as numbers, and only their style says what they are. */
function clockStylesOf(xml: string): Map<number, Clock> {
  const formats = new Map<string, string>();
  const styles = new Map<number, Clock>();
  let isInCells = false;
  let style = 0;
  for (const { type, name, attributes } of readXml(xml)) {
    if (name === "cellXfs") isInCells = type === "open";
    if (type !== "open") continue;
    if (name === "numFmt") formats.set(attributes.numFmtId ?? "", attributes.formatCode ?? "");
    if (name !== "xf" || !isInCells) continue;
    const clock = clockOf(Number(attributes.numFmtId), formats.get(attributes.numFmtId ?? "") ?? "");
    if (clock) styles.set(style, clock);
    style += 1;
  }
  return styles;
}

/** The first ones are part of every spreadsheet, and have a number only. */
function clockOf(id: number, format: string): Clock | null {
  if ((id >= 14 && id <= 17) || id === 22) return "date";
  if (id >= 18 && id <= 21) return "time";
  if (id === 46 || /\[h+\]/i.test(format)) return "length";
  // Without what stands in quotes or brackets, such as a currency or a colour.
  const letters = format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  if (/[yd]/i.test(letters)) return "date";
  return /h/i.test(letters) ? "time" : null;
}

function toClock(days: number, clock: Clock, firstDay: number): string {
  if (clock === "length") {
    const minutes = Math.round(Math.abs(days) * 24 * 60);
    return `${days < 0 ? "-" : ""}${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`;
  }
  const date = new Date(firstDay + Math.round(days * DAY_MS));
  if (Number.isNaN(date.getTime())) return String(days);
  const [day = "", time = ""] = date.toISOString().split("T");
  if (clock === "time") return time.slice(0, 5);
  return Number.isInteger(days) ? day : `${day} ${time.slice(0, 5)}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function unpack(bytes: Uint8Array, isWanted: (name: string) => boolean): Parts {
  let size = 0;
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!isWanted(name)) return false;
      size += originalSize;
      if (size > MOST_UNPACKED) throw new TooMuchInside("The file is too large once it is unpacked");
      return true;
    },
  });
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)]));
}

interface XmlToken {
  type: "open" | "close" | "text";
  /** Without its namespace. */
  name: string;
  attributes: Record<string, string>;
  value: string;
}

/** A name is taken whole or not at all. With every part of a long one tried, a small file would take minutes. */
const TOKEN = /<(\/?)(?:[\w-]+:)?([\w-]+)(?![\w-])([^<>]*)>|([^<]+)/g;
const ATTRIBUTE = /(?<![\w-])(?:[\w-]+:)?([\w-]+)="([^"]*)"/g;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/**
 * Goes through the file once from start to end, so that one that is broken on purpose takes no longer than
 * another. An empty element opens and closes.
 */
function* readXml(xml: string): Generator<XmlToken> {
  for (const [, slash, name = "", rest = "", words] of xml.matchAll(TOKEN)) {
    if (words !== undefined) {
      yield { type: "text", name: "", attributes: {}, value: decodeEntities(words) };
      continue;
    }
    if (slash) {
      yield { type: "close", name, attributes: {}, value: "" };
      continue;
    }
    const attributes = Object.fromEntries(
      [...rest.matchAll(ATTRIBUTE)].map(([, key = "", value = ""]) => [key, decodeEntities(value)]),
    );
    yield { type: "open", name, attributes, value: "" };
    if (rest.endsWith("/")) yield { type: "close", name, attributes: {}, value: "" };
  }
}

function* tags(xml = ""): Generator<XmlToken> {
  for (const token of readXml(xml)) if (token.type === "open") yield token;
}

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}
