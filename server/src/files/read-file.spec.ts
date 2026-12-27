import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { deflateSync } from "node:zlib";

import { strToU8, zipSync } from "fflate";

import { type AttachedFile, describeFiles } from "./attached-file.ts";
import { extract, type ReadableKind } from "./extract.ts";
import { type FileKind, kindOf } from "./file-kind.ts";
import { readFile } from "./read-file.ts";
import { Room } from "./room.ts";

const signal = new AbortController().signal;
const zip = (files: Record<string, string>) =>
  Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))));
/** In this process, which is faster. */
const read = (bytes: Buffer) => extract(kindOf(bytes) as ReadableKind, bytes);
/** As the server does it, in a process of its own. */
const open = (bytes: Buffer, userId = "asha") => readFile(userId, kindOf(bytes) as FileKind, bytes, signal);

/** A PDF of these objects. The first one is its catalog. */
function pdf(objects: (string | Buffer)[]): Buffer {
  const parts = [Buffer.from("%PDF-1.7\n")];
  const places: number[] = [];
  const add = (part: string | Buffer) => parts.push(Buffer.from(part));
  objects.forEach((object, index) => {
    places.push(parts.reduce((length, part) => length + part.length, 0));
    add(`${index + 1} 0 obj\n`);
    add(object);
    add("\nendobj\n");
  });
  const end = parts.reduce((length, part) => length + part.length, 0);
  const table = places.map((place) => `${String(place).padStart(10, "0")} 00000 n \n`).join("");
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${end}\n%%EOF`);
  return Buffer.concat(parts);
}

const stream = (content: string, entries = "") => {
  const packed = deflateSync(content);
  return Buffer.concat([Buffer.from(`<< /Length ${packed.length} /Filter /FlateDecode ${entries} >>\nstream\n`), packed, Buffer.from("\nendstream")]);
};

/** One page that says `words`. */
const pageOf = (words: string) =>
  pdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>",
    stream(`BT /F 1 Tf (${words}) Tj ET`),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]);

/** Each drawing draws the next one ten times, so this file of 2 KB would take days. */
function endlessPdf(): Buffer {
  const drawing = (next: number) => `/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /XObject << /X ${next} 0 R >> /Font << /F ${next} 0 R >> >>`;
  const levels = Array.from({ length: 10 }, (_, level) => stream("/X Do ".repeat(10), drawing(level + 6)));
  return pdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /XObject << /X 5 0 R >> >> >>",
    stream("/X Do"),
    ...levels,
    stream("BT /F 1 Tf (a) Tj ET", drawing(levels.length + 6)),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]);
}

const cells = (xml: string) =>
  zip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="Kharcha &amp; co" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>Chai</t></si><si><r><t>Pani</t></r><r><t xml:space="preserve"> puri</t></r></si></sst>`,
    "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;day&quot; 0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="20"/><xf numFmtId="46"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${xml}</sheetData></worksheet>`,
  });

describe("kindOf", () => {
  it("goes by what is in a file", () => {
    assert.equal(kindOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image");
    assert.equal(kindOf(Buffer.from("\n%PDF-1.7\n")), "pdf");
    assert.equal(kindOf(Buffer.from("नमस्ते,1\n")), "text");
    assert.equal(kindOf(zip({ "word/document.xml": "" })), "document");
    assert.equal(kindOf(zip({ "xl/workbook.xml": "" })), "spreadsheet");
    assert.equal(kindOf(zip({ "ppt/presentation.xml": "" })), "slides");
  });

  it("refuses what cannot be read", () => {
    assert.equal(kindOf(zip({ "photos/a.jpg": "" })), null);
    assert.equal(kindOf(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01])), null);
    assert.equal(kindOf(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])), null);
  });
});

describe("readFile", () => {
  it("reads the text of Word files, with their tables", async () => {
    const xml = `<w:document><w:body>
      <w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>Deposit: ₹50,000 &amp; no more</w:t></w:r></w:p>
      <w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Month</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc><w:tc><w:p><w:r><w:t>Rent</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`;
    assert.deepEqual(await read(zip({ "word/document.xml": xml })), {
      text: "Deposit: ₹50,000 & no more\nA\tB\nC\nMonth | | Rent |",
    });
  });

  it("reads spreadsheets, with dates as dates and empty cells in their place", async () => {
    const bytes = cells(
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/>` +
        `<row r="3"><c r="A3" s="1"><v>46361</v></c><c r="B3" s="3" t="n"><v>46362.75</v></c><c r="C3" s="2"><v>46361</v></c><c r="D3" t="b"><v>1</v></c><c r="E3" t="inlineStr"><is><t>ok</t></is></c><c r="F3" s="4"><v>0.39583333333333331</v></c></row>`,
    );
    assert.deepEqual(await read(bytes), {
      text: "[Sheet: Kharcha & co]\nChai |  | Pani puri\n2026-12-05 | 2026-12-06 18:00 | 46361 | TRUE | ok | 09:30",
    });
  });

  it("shows times as times, however many days they are", async () => {
    const bytes = cells(
      `<row r="1"><c r="A1" s="4"><v>0</v></c><c r="B1" s="4"><v>0.375</v></c><c r="C1" s="4"><v>1</v></c><c r="D1" s="5"><v>1.0625</v></c><c r="E1" s="5"><v>0</v></c></row>`,
    );
    assert.deepEqual(await read(bytes), { text: "[Sheet: Kharcha & co]\n00:00 | 09:00 | 00:00 | 25:30 | 00:00" });
  });

  it("reads slides in their order", async () => {
    const slide = (text: string) => `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
    const bytes = zip({ "ppt/presentation.xml": "", "ppt/slides/slide10.xml": slide("Last"), "ppt/slides/slide2.xml": slide("First") });
    assert.deepEqual(await read(bytes), { text: "[Slide 1]\nFirst\n\n[Slide 2]\nLast" });
  });

  it("reads text that is not UTF-8", async () => {
    assert.deepEqual(await read(Buffer.from("\ufeffCafé", "utf16le")), { text: "Café" });
    assert.deepEqual(await read(Buffer.from("Café", "latin1")), { text: "Café" });
  });

  it("says why a file cannot be read", async () => {
    assert.deepEqual(await read(Buffer.from("%PDF-1.7 nothing")), { problem: "It is damaged and could not be opened." });
    assert.deepEqual(await read(Buffer.from("  \n ")), { problem: "There is no text in it." });
    assert.deepEqual(await read(zip({ "word/document.xml": " ".repeat(41 * 1024 * 1024) })), { problem: "There is too much in it to open." });
  });

  it("keeps no more of a long file than the model can see, and says so", async () => {
    const contents = await read(Buffer.from("word ".repeat(100_000)));
    assert.ok("text" in contents && contents.text.length < 151_000);
    assert.match(contents.text, /The file goes on/);
  });

  it("takes no longer for a file that is broken on purpose", async () => {
    const startedAt = Date.now();
    await read(cells(`<row><c><v`.repeat(200_000)));
    await read(zip({ "word/document.xml": "<w:t ".repeat(400_000) }));
    await read(zip({ "word/document.xml": `<${"a".repeat(400_000)}` }));
    await read(zip({ "word/document.xml": `<w ${"a".repeat(400_000)}>` }));
    await read(Buffer.from(`a${" ".repeat(400_000)}b`));
    assert.ok(Date.now() - startedAt < 5_000);
  });

  it("does not fill the memory with a small spreadsheet whose cells all show the same long text", async () => {
    const long = zip({
      "xl/workbook.xml": `<workbook><sheets>${`<sheet name="A" r:id="rId1"/>`.repeat(50)}</sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst><si><t>${"a".repeat(5_000_000)}</t></si></sst>`,
      "xl/worksheets/sheet1.xml": `<row>${`<c t="s"><v>0</v></c>`.repeat(100)}</row>`.repeat(100),
    });
    const contents = await read(long);
    assert.ok("text" in contents && contents.text.length < 151_000);
    assert.match(contents.text, /The file goes on/);
  });

  it("leaves out what the database cannot keep", async () => {
    assert.deepEqual(await open(Buffer.from("\ufeffa\0b", "utf16le")), { text: "ab" });
    assert.deepEqual(await open(zip({ "word/document.xml": "<w:t>a&#0;b</w:t>" })), { text: "ab" });
    const cut = await open(Buffer.from(`a${"😀".repeat(100_000)}`));
    assert.ok("text" in cut);
    assert.doesNotMatch(cut.text, /\p{Surrogate}/u);
  });
});

describe("a file that is opened in a process of its own", { timeout: 60_000 }, () => {
  /** How long this process, which writes all replies, could do nothing else at most. */
  async function longestBlock(work: Promise<unknown>): Promise<number> {
    let longest = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 10);
    await work;
    clearInterval(timer);
    return longest;
  }

  it("is read as before", async () => {
    assert.deepEqual(await open(pageOf("Rent agreement for two years")), { text: "[Page 1]\nRent agreement for two years" });
    assert.deepEqual(await open(cells(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`)), { text: "[Sheet: Kharcha & co]\nChai" });
    assert.deepEqual(await open(Buffer.from("%PDF-1.7 nothing")), { problem: "It is damaged and could not be opened." });
  });

  it("cannot fill the memory of the server", async () => {
    const small = zip({ "word/document.xml": `<w:t>${"&amp;".repeat(7_500_000)}</w:t>` });
    assert.ok(small.length < 100_000, String(small.length));
    let contents: unknown;
    const blocked = await longestBlock(open(small).then((read) => (contents = read)));
    assert.deepEqual(contents, { problem: "There is too much in it to open." });
    assert.ok(blocked < 500, `${blocked} ms`);
  });

  it("is given up when it never ends, and holds up nobody else", async () => {
    const endless = endlessPdf();
    assert.ok(endless.length < 5_000, String(endless.length));
    let contents: unknown;
    const started = performance.now();
    const opening = open(endless).then((read) => (contents = read));
    assert.deepEqual(await open(Buffer.from("hello"), "ravi"), { text: "hello" });
    assert.ok(performance.now() - started < 10_000);
    const blocked = await longestBlock(opening);
    assert.deepEqual(contents, { problem: "There is too much in it to open." });
    assert.ok(blocked < 500, `${blocked} ms`);
  });

  it("is left alone when the server stops, and not taken for one that cannot be read", async () => {
    const stopping = new AbortController();
    const opening = readFile("asha", "pdf", endlessPdf(), stopping.signal);
    setTimeout(() => stopping.abort(), 300);
    await assert.rejects(opening, { name: "AbortError" });
  });
});

describe("Room", () => {
  const isIn = async (entering: Promise<unknown>) => (await Promise.race([entering.then(() => true), delay(5)])) === true;

  it("lets in as much as there is room for, one after the other", async () => {
    const room = new Room(10, 5);
    const leave = await room.enter("a", 6);
    const large = room.enter("b", 8);
    const small = room.enter("c", 1);
    // Or the large one would wait for as long as small ones come.
    assert.deepEqual([await isIn(large), await isIn(small)], [false, false]);
    leave();
    leave();
    assert.deepEqual([await isIn(large), await isIn(small)], [true, true]);
    assert.equal(await isIn(room.enter("d", 2)), false);
  });

  it("lets nobody take all of it", async () => {
    const room = new Room(10, 2);
    const leave = await room.enter("a");
    await room.enter("a");
    const third = room.enter("a");
    assert.equal(await isIn(third), false);
    assert.equal(await isIn(room.enter("b")), true);
    leave();
    assert.equal(await isIn(third), true);
  });

  it("lets in what is larger than all of it, once it is empty", async () => {
    const room = new Room(10, 2);
    const leave = await room.enter("a", 100);
    assert.equal(await isIn(room.enter("b", 1)), false);
    leave();
  });

  it("forgets who has given up", async () => {
    const room = new Room(10, 2);
    const leave = await room.enter("a", 5);
    const patience = new AbortController();
    const large = room.enter("b", 10, patience.signal);
    const small = room.enter("c", 5);
    assert.equal(await isIn(small), false);
    patience.abort(new Error("That took too long"));
    await assert.rejects(large, /too long/);
    assert.equal(await isIn(small), true);
    leave();
    await assert.rejects(room.enter("d", 1, patience.signal), /too long/);
  });
});

describe("describeFiles", () => {
  const file = (name: string, text: string): AttachedFile => ({ id: name, name, kind: "text", size: 1, width: null, height: null, contents: { text } });

  it("shares the room out, and gives what short files leave over to long ones", () => {
    const text = describeFiles([file("long.txt", "word ".repeat(60_000)), file("short.txt", "Only this.")]);
    assert.match(text, /File 1: long\.txt[\s\S]*goes on[\s\S]*File 2: short\.txt\nWhat is in it:\nOnly this\.\n/);
    // A quarter of 128,000 tokens is about 128,000 letters.
    assert.ok(text.length > 100_000 && text.length < 140_000, String(text.length));
  });

  it("says what it does not know", () => {
    const { contents: _contents, ...unread } = file("a.pdf", "");
    const text = describeFiles([unread, { ...unread, contents: { problem: "It is protected with a password." } }]);
    assert.match(text, /not been opened yet[\s\S]*could not be read\. It is protected with a password\./);
    assert.equal(describeFiles([]), "");
  });
});
