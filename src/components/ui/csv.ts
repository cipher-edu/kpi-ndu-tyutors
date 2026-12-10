/*
 * CSV (UX §3.4, DESIGN §7.6): RFC 4180, `;` emas `,`, UTF-8 BOM (Excel kirillni to'g'ri ochsin), CRLF.
 * Formula injection himoyasi (OWASP): `= + - @ \t \r` bilan boshlanuvchi MATN katakka `'` qo'shiladi; raqamlar tegilmaydi.
 * Sof funksiyalar (server/client).
 */
export type CsvCell = string | number | boolean | null | undefined;

const DANGEROUS = /^[=+\-@\t\r]/;

export function csvEscape(v: CsvCell): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = String(v);
  if (DANGEROUS.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: CsvCell[], rows: CsvCell[][]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}

/** `tyutorlar_2026-12-10.csv` (Toshkent sanasi). */
export function csvFilename(base: string, now: Date = new Date()): string {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const safe = base.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "") || "eksport";
  return `${safe}_${d}.csv`;
}

/** Brauzerda yuklab olish (faqat client). */
export function downloadCsv(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
