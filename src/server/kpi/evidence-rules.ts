/**
 * D-129 · KPI dalil yozuvlari va fayl qoidalari — SOF modul (DB/Next importsiz): server servislari, klient formalari
 * (EvidenceForm, AppealForm, ReviewForm) va unit testlar BIR XIL qiymat va funksiyalarni ishlatadi.
 *
 *  - Dalil (submission) ichida bir nechta YOZUV (tadbir/hujjat): sarlavha 3–150 belgi (majburiy), izoh ≤ 2000, sana (davr ichida), 1–5 fayl.
 *  - Yozuvlar soni (D-131 tartibi): `app_settings['kpi.evidence'].perCriterion[code]` → mezon `config.maxEntries` →
 *    `app_settings['kpi.evidence'].maxEntries` (umumiy) → 10; `quantity_capped` mezonda kamida ⌈cap / perUnit⌉; mutlaq chegara 50.
 *  - Fayl: ≤ `maxFileMb` (0.5–2 MB, standart 2), yozuvga ≤ `filesPerEntry` (1–5, standart 5), turlar — magic bytes
 *    (PDF/JPEG/PNG/WebP/DOCX/XLSX); fayl sarlavhasi ixtiyoriy (standart — asl nom), ≤ 150.
 *  - Sozlamalar (`/settings/kpi-evidence`) — `parseEvidenceSettings` (o'qish, xatoga chidamli); saqlash — `src/server/kpi/evidence-settings.ts` (Zod, audit).
 *  - E'tiroz (appeal) fayllari — shu qoida: ≤ 5 fayl, ≤ 2 MB.
 *  - Yozuv/fayl qo'shish/tahrirlash/o'chirish — faqat `draft|returned` dalil; tasdiqlangan/rad etilgan — O'CHIRILMAYDI (D-128).
 */

export const EVIDENCE_MAX_BYTES = 2 * 1024 * 1024;
export const EVIDENCE_MAX_MB = 2;
export const MAX_FILES_PER_ENTRY = 5;
/** E'tiroz (yozuvsiz) — butun e'tirozga. */
export const MAX_FILES_PER_APPEAL = 5;
export const DEFAULT_MAX_ENTRIES = 10;
export const MAX_ENTRIES_HARD = 50;
export const ENTRY_TITLE_MIN = 3;
export const ENTRY_TITLE_MAX = 150;
export const ENTRY_NOTE_MAX = 2000;
export const FILE_TITLE_MAX = 150;
export const EVIDENCE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,application/pdf,image/jpeg,image/png,image/webp";
export const EVIDENCE_TYPES_TEXT = "PDF, JPG, PNG, WebP, DOCX, XLSX";
export const FILE_TOO_LARGE_MESSAGE = `Fayl ${EVIDENCE_MAX_MB} MB dan katta`;

/* ═════════════════════ D-131: sozlanadigan chegaralar ═════════════════════ */

export const EVIDENCE_SETTINGS_KEY = "kpi.evidence";
/** Sozlama chegaralari (UI `min/max` va Zod bir manbadan). */
export const EVIDENCE_BOUNDS = {
  maxEntries: { min: 1, max: MAX_ENTRIES_HARD, def: DEFAULT_MAX_ENTRIES },
  filesPerEntry: { min: 1, max: MAX_FILES_PER_ENTRY, def: MAX_FILES_PER_ENTRY },
  maxFileMb: { min: 0.5, max: EVIDENCE_MAX_MB, def: EVIDENCE_MAX_MB, step: 0.1 },
} as const;

/** Saqlangan qiymat (`app_settings['kpi.evidence']`). `maxEntries = null` — umumiy qiymat berilmagan (standart 10). */
export type EvidenceSettings = { maxEntries: number | null; filesPerEntry: number; maxFileMb: number; perCriterion: Record<string, number> };
/** Klient formalari uchun amaldagi fayl chegaralari. */
export type EvidenceFileLimits = { filesPerEntry: number; maxBytes: number; maxMb: number };

export const DEFAULT_EVIDENCE_SETTINGS: EvidenceSettings = { maxEntries: null, filesPerEntry: MAX_FILES_PER_ENTRY, maxFileMb: EVIDENCE_MAX_MB, perCriterion: {} };
export const DEFAULT_FILE_LIMITS: EvidenceFileLimits = { filesPerEntry: MAX_FILES_PER_ENTRY, maxBytes: EVIDENCE_MAX_BYTES, maxMb: EVIDENCE_MAX_MB };

const intIn = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const mbIn = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < EVIDENCE_BOUNDS.maxFileMb.min || n > EVIDENCE_BOUNDS.maxFileMb.max) return null;
  return Math.round(n * 10) / 10;
};

/** DB qiymatini o'qish: noto'g'ri/chegaradan tashqari maydon — standart (xatoga chidamli; 2 MB dan hech qachon oshmaydi). */
export function parseEvidenceSettings(raw: unknown): EvidenceSettings {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const per: Record<string, number> = {};
  const src = v.perCriterion && typeof v.perCriterion === "object" ? (v.perCriterion as Record<string, unknown>) : {};
  for (const [code, n] of Object.entries(src)) {
    const k = intIn(n, EVIDENCE_BOUNDS.maxEntries.min, EVIDENCE_BOUNDS.maxEntries.max);
    if (k !== null && code.trim()) per[code] = k;
  }
  return {
    maxEntries: intIn(v.maxEntries, EVIDENCE_BOUNDS.maxEntries.min, EVIDENCE_BOUNDS.maxEntries.max),
    filesPerEntry: intIn(v.filesPerEntry, EVIDENCE_BOUNDS.filesPerEntry.min, EVIDENCE_BOUNDS.filesPerEntry.max) ?? MAX_FILES_PER_ENTRY,
    maxFileMb: mbIn(v.maxFileMb) ?? EVIDENCE_MAX_MB,
    perCriterion: per,
  };
}

export function fileLimitsOf(s: Pick<EvidenceSettings, "filesPerEntry" | "maxFileMb">): EvidenceFileLimits {
  const mb = Math.min(EVIDENCE_MAX_MB, s.maxFileMb);
  return { filesPerEntry: Math.min(MAX_FILES_PER_ENTRY, s.filesPerEntry), maxBytes: Math.min(EVIDENCE_MAX_BYTES, Math.round(mb * 1024 * 1024)), maxMb: mb };
}

export const fileTooLargeMessage = (mb: number = EVIDENCE_MAX_MB) => `Fayl ${formatMb(mb)} MB dan katta`;
/** 2 → "2", 1.5 → "1,5" (o'zbekcha o'nlik vergul). */
export const formatMb = (mb: number) => (Number.isInteger(mb) ? String(mb) : mb.toFixed(1).replace(".", ","));

/** quantity_capped: barcha birliklarni isbotlash uchun kerakli minimum yozuvlar (⌈cap/perUnit⌉), boshqa tur — null. */
export function minEntriesFor(kind: string, config: Record<string, unknown> | null | undefined): number | null {
  if (kind !== "quantity_capped") return null;
  const cfg = (config ?? {}) as { cap?: unknown; perUnit?: unknown };
  const cap = Number(cfg.cap);
  const per = Number(cfg.perUnit);
  return Number.isFinite(cap) && Number.isFinite(per) && cap > 0 && per > 0 ? Math.min(MAX_ENTRIES_HARD, Math.ceil(cap / per - 1e-9)) : null;
}

export const normText = (v: unknown): string => String(v ?? "").trim().replace(/\s+/g, " ");

export type EntryInput = { title: string; note: string | null; eventDate: string | null };
export type EntryCheck = { ok: true; value: EntryInput } | { ok: false; fields: Record<string, string> };

/** Yozuv maydonlari: sarlavha 3–150, izoh ≤ 2000, sana YYYY-MM-DD va (berilsa) davr ichida. */
export function checkEntryInput(raw: { title?: unknown; note?: unknown; eventDate?: unknown }, range?: { from: string; to: string } | null): EntryCheck {
  const fields: Record<string, string> = {};
  const title = normText(raw.title);
  if (title.length < ENTRY_TITLE_MIN) fields.title = `Sarlavha kamida ${ENTRY_TITLE_MIN} belgi`;
  else if (title.length > ENTRY_TITLE_MAX) fields.title = `Sarlavha ko'pi bilan ${ENTRY_TITLE_MAX} belgi`;
  const note = String(raw.note ?? "").trim();
  if (note.length > ENTRY_NOTE_MAX) fields.note = `Izoh ko'pi bilan ${ENTRY_NOTE_MAX} belgi`;
  const d = String(raw.eventDate ?? "").trim();
  if (d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) fields.eventDate = "Sana noto'g'ri";
    else if (range && (d < range.from || d > range.to)) fields.eventDate = `Sana davrdan tashqarida: ${range.from} – ${range.to}`;
  }
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, value: { title, note: note || null, eventDate: d || null } };
}

/** Fayl sarlavhasi: ixtiyoriy, bo'sh → asl fayl nomi; ≤ 150. */
export function fileTitle(raw: unknown, originalName: string): string {
  const t = normText(raw);
  return (t || normText(originalName) || "fayl").slice(0, FILE_TITLE_MAX);
}

export type FileCheck = { ok: true } | { ok: false; code: "empty" | "too_large" | "type"; message: string; compressible: boolean };

const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const ALLOWED_EXT = /\.(pdf|jpe?g|png|webp|docx|xlsx)$/i;

export function isImageName(name: string, mime?: string | null): boolean {
  return IMAGE_EXT.test(name) || /^image\/(jpeg|png|webp)$/i.test(mime ?? "");
}

/**
 * Klient (oldindan) va server (yakuniy) fayl tekshiruvi: bo'sh, ≤ 2 MB, kengaytma. Turini server baribir magic bytes bilan tekshiradi.
 * Katta rasm — `compressible` (klient canvas → JPEG taklif qiladi); katta PDF/DOCX/XLSX — aniq xato.
 */
export function checkFile(f: { name: string; size: number; type?: string | null }, max = EVIDENCE_MAX_BYTES): FileCheck {
  const tooLarge = fileTooLargeMessage(Math.round((max / 1024 / 1024) * 10) / 10);
  if (f.size <= 0) return { ok: false, code: "empty", message: "Fayl bo'sh", compressible: false };
  if (!ALLOWED_EXT.test(f.name) && !isImageName(f.name, f.type)) return { ok: false, code: "type", message: `Fayl turi qo'llab-quvvatlanmaydi (${EVIDENCE_TYPES_TEXT})`, compressible: false };
  if (f.size > max) {
    const img = isImageName(f.name, f.type);
    return {
      ok: false,
      code: "too_large",
      message: img
        ? `${tooLarge} — rasmni siqib yuklash mumkin`
        : `${tooLarge} (${(f.size / 1024 / 1024).toFixed(1)} MB). Hajmini kichraytiring (masalan, PDF'ni siqing yoki sahifalarga bo'ling)`,
      compressible: img,
    };
  }
  return { ok: true };
}

/**
 * Yozuvlar chegarasi (D-131 tartibi): `override` (app_settings perCriterion[code]) → mezon `config.maxEntries` → `settingMax`
 * (umumiy) → 10; `quantity_capped` — kamida ⌈cap/perUnit⌉; natija 1…50.
 */
export function maxEntriesFor(kind: string, config: Record<string, unknown> | null | undefined, settingMax?: number | null, override?: number | null): number {
  const cfg = (config ?? {}) as { maxEntries?: unknown };
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 1;
  const fromCfg = Number(cfg.maxEntries);
  const base = ok(override) ? Math.floor(override!) : ok(fromCfg) ? Math.floor(fromCfg) : ok(settingMax) ? Math.floor(settingMax!) : DEFAULT_MAX_ENTRIES;
  const min = minEntriesFor(kind, config);
  const n = min !== null ? Math.max(base, min) : base;
  return Math.min(MAX_ENTRIES_HARD, Math.max(1, n));
}

/** Manba (UI jadvali uchun): qaysi qoida amal qilyapti. */
export function maxEntriesSource(config: Record<string, unknown> | null | undefined, settingMax?: number | null, override?: number | null): "criterion" | "model" | "general" | "default" {
  const cfg = Number((config ?? {}).maxEntries);
  if (typeof override === "number" && override >= 1) return "criterion";
  if (Number.isFinite(cfg) && cfg >= 1) return "model";
  if (typeof settingMax === "number" && settingMax >= 1) return "general";
  return "default";
}

/** Chegaradan oshgan (sozlama kamaytirilgan) dalil: mavjud yozuvlar saqlanadi, yangi qo'shish bloklanadi. */
export function entriesOverLimitText(count: number, limit: number): string | null {
  if (count < limit) return null;
  return count > limit
    ? `Yozuvlar soni chegaradan oshgan (${count} / ${limit}): mavjud yozuvlar saqlanadi, yangi yozuv qo'shib bo'lmaydi`
    : `Yozuvlar chegarasi: ${limit} ta — yangi yozuv qo'shib bo'lmaydi`;
}

/** Tyutor yozuv/fayl o'zgartira oladimi (holat bo'yicha). Davr va flag — alohida (server). */
export function entriesEditable(status: string | null | undefined): boolean {
  return !status || status === "draft" || status === "returned";
}

/** Holat bo'yicha taqiq matni (UI va server bir xil): qaror qilingan → D-128 matni. */
export function entryLockReason(status: string | null | undefined): string | null {
  if (status === "approved" || status === "rejected") return "Tasdiqlangan/rad etilgan hujjatni o'chirib bo'lmaydi";
  if (status === "submitted" || status === "in_review") return "Yuborilgan dalilni o'zgartirib bo'lmaydi — avval qaytarib oling";
  return null;
}

/** Topshirishdan oldin: har yozuvda 1–5 fayl. Xato matni yoki null. */
export function entriesSubmitProblem(entries: { title: string; fileCount: number }[]): string | null {
  const empty = entries.find((e) => e.fileCount < 1);
  if (empty) return `“${empty.title}” yozuviga kamida bitta fayl biriktiring`;
  const over = entries.find((e) => e.fileCount > MAX_FILES_PER_ENTRY);
  if (over) return `“${over.title}” yozuvida ${MAX_FILES_PER_ENTRY} tadan ko'p fayl`;
  return null;
}

/**
 * Komissiya: quantity_capped mezonda yozuvlar bo'yicha "hisoblanadi" belgilari → tasdiqlangan miqdor.
 * `counted` — tanlangan yozuv id'lari (faqat shu dalilning faol yozuvlari). Natija: miqdor yoki xato.
 */
export function countedQuantity(activeIds: readonly string[], counted: readonly string[]): { ok: true; quantity: number; ids: string[] } | { ok: false; message: string } {
  const set = new Set(activeIds);
  const uniq = [...new Set(counted)];
  const bad = uniq.find((id) => !set.has(id));
  if (bad) return { ok: false, message: "Belgilangan yozuv bu dalilga tegishli emas" };
  return { ok: true, quantity: uniq.length, ids: uniq };
}

/** Navbat/hisobot ko'rinishi: "2 yozuv · 5 fayl". */
export function entriesSummary(entries: number, files: number): string {
  return entries > 0 ? `${entries} yozuv · ${files} fayl` : `${files} fayl`;
}
