/**
 * Minimal OQIMLI `.xlsx` yozuvchi (D-85: yangi paketsiz, `node:zlib`). Faqat server.
 *
 * - ZIP: har yozuv deflate (bitta `DeflateRaw` oqimi, bo'laklar `Z_SYNC_FLUSH` bilan chiqariladi), CRC32 `zlib.crc32`,
 *   o'lchamlar "data descriptor" (flag bit 3) da — butun fayl xotirada yig'ilmaydi.
 * - Katakchalar: matn `inlineStr` (sharedStrings yo'q → oqimga mos), son `<v>`; formula YO'Q (matn hech qachon formula
 *   sifatida yozilmaydi — formula-injection imkonsiz).
 * - Uslublar: 0 oddiy, 1 sarlavha (qalin, kulrang fon), 2 butun son `#,##0`, 3 o'nlik `0.0`, 4 o'nlik `0.00`, 5 qalin (preambula, D-122).
 */
import "server-only";
import { constants, crc32, createDeflateRaw } from "node:zlib";

export type XlsxCellKind = "text" | "int" | "num1" | "num2";
export type XlsxColumn = { header: string; kind: XlsxCellKind; width?: number };
export type XlsxCell = string | number | null | undefined;

export type XlsxSheet = {
  name: string;
  columns: readonly XlsxColumn[];
  rows: AsyncIterable<readonly XlsxCell[][]> | Iterable<readonly XlsxCell[][]>;
  /** D-122: jadval ustidagi sarlavha qatorlari (qalin; birinchi ustunda) — rasmiy shakl: universitet, hisobot nomi, davr, sana. */
  preamble?: readonly string[];
  /** D-122: jadvaldan keyingi qatorlar (bitta bo'sh qatordan so'ng) — masalan imzo joylari. */
  footer?: readonly (readonly XlsxCell[])[];
};

const enc = new TextEncoder();

const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

export function xmlEscape(s: string): string {
  return s.replace(INVALID_XML, "").replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
}

/** 0 → A, 25 → Z, 26 → AA. */
export function colName(i: number): string {
  let n = i + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const STYLE: Record<XlsxCellKind, number> = { text: 0, int: 2, num1: 3, num2: 4 };

function cellXml(ref: string, v: XlsxCell, kind: XlsxCellKind): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "";
    return `<c r="${ref}" s="${STYLE[kind]}"><v>${v}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(String(v))}</t></is></c>`;
}

/** Varaq nomi: Excel cheklovlari (≤ 31 belgi, `[]:*?/\` yo'q). */
export function sheetName(s: string): string {
  return s.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Varaq";
}

async function* sheetXml(sheet: XlsxSheet): AsyncGenerator<string> {
  const cols = sheet.columns;
  const widths = cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? (c.kind === "text" ? 24 : 12)}" customWidth="1"/>`).join("");
  const pre = sheet.preamble ?? [];
  // Sarlavha qatori raqami: preambula + bitta bo'sh qator (bo'lsa) + 1.
  const h = pre.length ? pre.length + 2 : 1;
  yield `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${h}" topLeftCell="A${h + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/><cols>${widths}</cols><sheetData>`;
  if (pre.length) yield pre.map((t, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr" s="5"><is><t xml:space="preserve">${xmlEscape(t)}</t></is></c></row>`).join("");
  const head = cols.map((c, i) => `<c r="${colName(i)}${h}" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEscape(c.header)}</t></is></c>`).join("");
  yield `<row r="${h}">${head}</row>`;
  let r = h;
  for await (const chunk of sheet.rows) {
    let buf = "";
    for (const row of chunk) {
      r++;
      let cells = "";
      for (let i = 0; i < cols.length; i++) cells += cellXml(`${colName(i)}${r}`, row[i], cols[i].kind);
      buf += `<row r="${r}">${cells}</row>`;
    }
    if (buf) yield buf;
  }
  const last = `${colName(Math.max(cols.length - 1, 0))}${Math.max(r, h)}`;
  if (sheet.footer?.length) {
    let buf = "";
    let fr = r + 1;
    for (const row of sheet.footer) {
      fr++;
      let cells = "";
      for (let i = 0; i < row.length; i++) cells += cellXml(`${colName(i)}${fr}`, row[i], "text");
      buf += `<row r="${fr}">${cells}</row>`;
    }
    yield buf;
  }
  yield `</sheetData>${cols.length ? `<autoFilter ref="A${h}:${last}"/>` : ""}</worksheet>`;
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFEEF0F4"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
  `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function staticParts(sheets: readonly XlsxSheet[], created: Date): { name: string; body: string }[] {
  const names = sheets.map((s) => sheetName(s.name));
  const iso = created.toISOString().replace(/\.\d{3}Z$/, "Z");
  return [
    {
      name: "[Content_Types].xml",
      body:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      body:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    },
    {
      name: "docProps/core.xml",
      body:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
        `<dc:creator>Tyutor ERP</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created></cp:coreProperties>`,
    },
    {
      name: "docProps/app.xml",
      body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Tyutor ERP</Application></Properties>`,
    },
    {
      name: "xl/workbook.xml",
      body:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
        names.map((n, i) => `<sheet name="${xmlEscape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
        `</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      body:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
        `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "xl/styles.xml", body: STYLES_XML },
  ];
}

/* ───────── ZIP (oqimli) ───────── */

type Entry = { name: Uint8Array; crc: number; csize: number; usize: number; offset: number; time: number; date: number };

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

function u16(v: number[], n: number) {
  v.push(n & 0xff, (n >>> 8) & 0xff);
}
function u32(v: number[], n: number) {
  v.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
}

const FLAGS = 0x0008 | 0x0800; // data descriptor + UTF-8 nomlar

async function* zipEntry(name: string, parts: AsyncIterable<string> | Iterable<string>, offset: number, now: Date, out: Entry[]): AsyncGenerator<Uint8Array> {
  const nameBytes = enc.encode(name);
  const { time, date } = dosTime(now);
  const h: number[] = [];
  u32(h, 0x04034b50);
  u16(h, 20);
  u16(h, FLAGS);
  u16(h, 8);
  u16(h, time);
  u16(h, date);
  u32(h, 0);
  u32(h, 0);
  u32(h, 0);
  u16(h, nameBytes.length);
  u16(h, 0);
  const header = new Uint8Array([...h, ...nameBytes]);
  yield header;

  const queue: Uint8Array[] = [];
  let csize = 0;
  let usize = 0;
  let crc = 0;
  const d = createDeflateRaw({ level: 6 });
  d.on("data", (c: Buffer) => {
    csize += c.length;
    queue.push(new Uint8Array(c.buffer, c.byteOffset, c.length));
  });
  const ended = new Promise<void>((res, rej) => {
    d.once("end", res);
    d.once("error", rej);
  });
  for await (const part of parts) {
    const buf = Buffer.from(part, "utf8");
    if (!buf.length) continue;
    usize += buf.length;
    crc = crc32(buf, crc);
    d.write(buf);
    await new Promise<void>((res) => d.flush(constants.Z_SYNC_FLUSH, () => res()));
    while (queue.length) yield queue.shift()!;
  }
  d.end();
  await ended;
  while (queue.length) yield queue.shift()!;

  const dd: number[] = [];
  u32(dd, 0x08074b50);
  u32(dd, crc >>> 0);
  u32(dd, csize);
  u32(dd, usize);
  yield new Uint8Array(dd);
  out.push({ name: nameBytes, crc: crc >>> 0, csize, usize, offset, time, date });
}

function centralDirectory(entries: Entry[], cdOffset: number): Uint8Array {
  const v: number[] = [];
  for (const e of entries) {
    u32(v, 0x02014b50);
    u16(v, 20);
    u16(v, 20);
    u16(v, FLAGS);
    u16(v, 8);
    u16(v, e.time);
    u16(v, e.date);
    u32(v, e.crc);
    u32(v, e.csize);
    u32(v, e.usize);
    u16(v, e.name.length);
    u16(v, 0);
    u16(v, 0);
    u16(v, 0);
    u16(v, 0);
    u32(v, 0);
    u32(v, e.offset);
    for (const b of e.name) v.push(b);
  }
  const size = v.length;
  u32(v, 0x06054b50);
  u16(v, 0);
  u16(v, 0);
  u16(v, entries.length);
  u16(v, entries.length);
  u32(v, size);
  u32(v, cdOffset);
  u16(v, 0);
  return new Uint8Array(v);
}

/** `.xlsx` baytlari oqimi (bo'laklab). Varaqlar tartibi saqlanadi; birinchisi faol. */
export async function* xlsxStream(sheets: readonly XlsxSheet[], now: Date = new Date()): AsyncGenerator<Uint8Array> {
  const entries: Entry[] = [];
  let offset = 0;
  const all: { name: string; parts: AsyncIterable<string> | Iterable<string> }[] = [
    ...staticParts(sheets, now).map((p) => ({ name: p.name, parts: [p.body] })),
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, parts: sheetXml(s) })),
  ];
  for (const e of all) {
    for await (const chunk of zipEntry(e.name, e.parts, offset, now, entries)) {
      offset += chunk.length;
      yield chunk;
    }
  }
  yield centralDirectory(entries, offset);
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
