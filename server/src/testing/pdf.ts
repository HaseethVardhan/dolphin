import { deflateSync } from "node:zlib";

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
export const pdfThatSays = (words: string) =>
  pdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>",
    stream(`BT /F 1 Tf (${words}) Tj ET`),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]);

/** Each drawing draws the next one ten times, so this file of 2 KB would take days. */
export function endlessPdf(): Buffer {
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

/** Pages with nothing on them that is text, as a scanner makes them. */
export const scanOf = (pages: number) =>
  pdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages} /Kids [${"3 0 R ".repeat(pages)}] >>`,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>",
  ]);
