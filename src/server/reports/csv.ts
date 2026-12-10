/**
 * CSV (D-85): RFC 4180, ajratgich `,`, UTF-8 BOM, CRLF, `.` o'nlik, meta qator YO'Q.
 * Formula-injection himoyasi (OWASP): `= + - @ \t \r` bilan boshlanuvchi MATN katakka `'` qo'shiladi; sonlar tegilmaydi.
 */
export type CsvValue = string | number | null | undefined;

const DANGEROUS = /^[=+\-@\t\r]/;

export function csvCell(v: CsvValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = String(v);
  if (DANGEROUS.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvLine(cells: readonly CsvValue[]): string {
  return cells.map(csvCell).join(",") + "\r\n";
}

export const CSV_BOM = "﻿";
export const CSV_MIME = "text/csv; charset=utf-8";
