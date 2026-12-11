/*
 * Raqam/sana formati (ENGINEERING-STANDARDS §6): `uz-UZ`, vaqt zonasi Asia/Tashkent.
 * Ballar 2 xona (D-40), bo'sh qiymat — "—". Sof funksiyalar (server/client).
 */
export const TZ = "Asia/Tashkent";
export const EMPTY = "—";

/*
 * I-QW08: brauzerlarda `uz-UZ` ICU ma'lumoti bo'lmasligi mumkin (Chromium headless/ba'zi buildlar → "17,070"),
 * server (Node full-ICU) esa "17 070" beradi → hydration mismatch. Shu sabab raqam ICU'ga bog'lanmagan holda
 * formatlanadi: har doim mavjud `en-US` qismlari olinadi va uz-UZ ajratuvchilariga almashtiriladi
 * (guruh — U+00A0, kasr — ","). Natija server va klientda bir xil.
 */
const GROUP = "\u00a0";
const DECIMAL = ",";
const cache = new Map<string, Intl.NumberFormat>();

function fmt(v: number, opts: Intl.NumberFormatOptions): string {
  const key = JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-US", opts);
    cache.set(key, f);
  }
  let out = "";
  for (const p of f.formatToParts(v)) out += p.type === "group" ? GROUP : p.type === "decimal" ? DECIMAL : p.value;
  return out;
}

const NF: Intl.NumberFormatOptions = { maximumFractionDigits: 2 };
const SCORE: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export function formatNumber(v: number | null | undefined, opts?: Intl.NumberFormatOptions): string {
  if (v == null || Number.isNaN(v)) return EMPTY;
  return fmt(v, opts ?? NF);
}

/** KPI ball: 79,72 */
export function formatScore(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? EMPTY : fmt(v, SCORE);
}

/** Fayl hajmi: 45 → "45 B", 1536 → "1,5 KB", 2 097 152 → "2 MB" (I-QZ07: kichik fayl "0 KB" emas). */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || Number.isNaN(bytes) || bytes < 0) return EMPTY;
  if (bytes < 1024) return `${fmt(bytes, { maximumFractionDigits: 0 })} B`;
  if (bytes < 1024 * 1024) return `${fmt(bytes / 1024, { maximumFractionDigits: 1 })} KB`;
  return `${fmt(bytes / (1024 * 1024), { maximumFractionDigits: 1 })} MB`;
}

/** 84 → "84%", 84.25 → "84,3%" */
export function formatPercent(v: number | null | undefined, digits = 1): string {
  return v == null || Number.isNaN(v) ? EMPTY : `${fmt(v, { maximumFractionDigits: digits })}%`;
}

const pad = (n: number) => String(n).padStart(2, "0");

function parts(d: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, min: get("minute") };
}

const toDate = (v: Date | string | number) => (v instanceof Date ? v : new Date(v));

/** "10.12.2026" (Toshkent vaqti) */
export function formatDate(v: Date | string | number | null | undefined): string {
  if (v == null) return EMPTY;
  const d = toDate(v);
  if (Number.isNaN(d.getTime())) return EMPTY;
  const p = parts(d);
  return `${pad(p.d)}.${pad(p.m)}.${p.y}`;
}

/** "10.12.2026 14:20" (Toshkent vaqti) */
export function formatDateTime(v: Date | string | number | null | undefined): string {
  if (v == null) return EMPTY;
  const d = toDate(v);
  if (Number.isNaN(d.getTime())) return EMPTY;
  const p = parts(d);
  return `${pad(p.d)}.${pad(p.m)}.${p.y} ${pad(p.h)}:${pad(p.min)}`;
}

/** Nisbiy vaqt (bildirishnomalar): "hozirgina", "5 daqiqa oldin", "3 soat oldin", "kecha 14:20", aks holda "10.12.2026 14:20". */
export function formatRelative(v: Date | string | number | null | undefined, now: Date | number = Date.now()): string {
  if (v == null) return EMPTY;
  const d = toDate(v);
  if (Number.isNaN(d.getTime())) return EMPTY;
  const diff = (typeof now === "number" ? now : now.getTime()) - d.getTime();
  const min = Math.floor(diff / 60_000);
  if (diff < 0 || min < 1) return "hozirgina";
  if (min < 60) return `${min} daqiqa oldin`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} soat oldin`;
  const yesterday = formatDate((typeof now === "number" ? now : now.getTime()) - 86_400_000);
  if (formatDate(d) === yesterday) {
    const p = parts(d);
    return `kecha ${pad(p.h)}:${pad(p.min)}`;
  }
  return formatDateTime(d);
}
