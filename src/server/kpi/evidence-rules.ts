/**
 * D-129 · KPI dalil yozuvlari va fayl qoidalari — SOF modul (DB/Next importsiz): server servislari, klient formalari
 * (EvidenceForm, AppealForm, ReviewForm) va unit testlar BIR XIL qiymat va funksiyalarni ishlatadi.
 *
 *  - Dalil (submission) ichida bir nechta YOZUV (tadbir/hujjat): sarlavha 3–150 belgi (majburiy), izoh ≤ 2000, sana (davr ichida), 1–5 fayl.
 *  - Yozuvlar soni: sozlanadi (mezon `config.maxEntries` → `app_settings['kpi.evidence'].maxEntries` → 10);
 *    `quantity_capped` mezonda kamida ⌈cap / perUnit⌉ (barcha birliklarni isbotlash mumkin bo'lsin); mutlaq chegara 50.
 *  - Fayl: ≤ 2 MB, yozuvga ≤ 5 ta, turlar — magic bytes (PDF/JPEG/PNG/WebP/DOCX/XLSX); fayl sarlavhasi ixtiyoriy (standart — asl nom), ≤ 150.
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
  if (f.size <= 0) return { ok: false, code: "empty", message: "Fayl bo'sh", compressible: false };
  if (!ALLOWED_EXT.test(f.name) && !isImageName(f.name, f.type)) return { ok: false, code: "type", message: `Fayl turi qo'llab-quvvatlanmaydi (${EVIDENCE_TYPES_TEXT})`, compressible: false };
  if (f.size > max) {
    const img = isImageName(f.name, f.type);
    return {
      ok: false,
      code: "too_large",
      message: img
        ? `${FILE_TOO_LARGE_MESSAGE} — rasmni siqib yuklash mumkin`
        : `${FILE_TOO_LARGE_MESSAGE} (${(f.size / 1024 / 1024).toFixed(1)} MB). Hajmini kichraytiring (masalan, PDF'ni siqing yoki sahifalarga bo'ling)`,
      compressible: img,
    };
  }
  return { ok: true };
}

/** Yozuvlar chegarasi (sozlanadigan). */
export function maxEntriesFor(kind: string, config: Record<string, unknown> | null | undefined, settingMax?: number | null): number {
  const cfg = (config ?? {}) as { maxEntries?: unknown; cap?: unknown; perUnit?: unknown };
  const fromCfg = Number(cfg.maxEntries);
  const base = Number.isFinite(fromCfg) && fromCfg >= 1 ? Math.floor(fromCfg) : settingMax && settingMax >= 1 ? Math.floor(settingMax) : DEFAULT_MAX_ENTRIES;
  let n = base;
  if (kind === "quantity_capped") {
    const cap = Number(cfg.cap);
    const per = Number(cfg.perUnit);
    if (Number.isFinite(cap) && Number.isFinite(per) && cap > 0 && per > 0) n = Math.max(n, Math.ceil(cap / per - 1e-9));
  }
  return Math.min(MAX_ENTRIES_HARD, Math.max(1, n));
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
