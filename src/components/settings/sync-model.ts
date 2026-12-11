/**
 * F3 · `/settings/sync` sof yordamchilari (DB/Next'siz — unit test qilinadi). Faqat serverdan kelgan real qiymatlardan hisoblaydi;
 * ma'lumot bo'lmasa `null`/"—" qaytaradi (soxta raqam yo'q).
 */
import type { Tone } from "@/components/ui";
import type { SyncOverviewDto, SyncResourceDto, SyncResourceState, SyncRunDto } from "./types";

/** Kursorli (inkremental bo'la oladigan) resurslar — B1 `service.ts` `CURSORED` bilan bir xil. Qolganlari server tomonida doim full. */
export const MODE_SELECTABLE: ReadonlySet<string> = new Set(["students", "student_status", "status_events", "attendance", "all"]);

export const STATE_META: Record<SyncResourceState, { label: string; tone: Tone; hint: string }> = {
  ok: { label: "Yangi", tone: "success", hint: "Oxirgi sinxron jadval bo'yicha vaqtida" },
  running: { label: "Bajarilmoqda", tone: "info", hint: "Hozir sinxronlanmoqda" },
  stale: { label: "Eskirgan", tone: "warning", hint: "Oxirgi muvaffaqiyatli sinxron jadval oralig'ining 2 baravaridan eski" },
  not_synced: { label: "Sinxronlanmagan", tone: "neutral", hint: "Bu resurs hali birorta marta muvaffaqiyatli sinxronlanmagan" },
  failed: { label: "Xato", tone: "danger", hint: "Oxirgi run xato bilan tugagan" },
};

/** Sinxron xato kodlari (PII'siz) → odam tilida. Noma'lum kod o'zi ko'rsatiladi. */
const NOTE_TEXT: Record<string, string> = {
  UNAUTHORIZED: "HEMIS token yaroqsiz (401/403)",
  RATE_LIMITED: "HEMIS limiti (429) — pauza",
  CIRCUIT_OPEN: "HEMIS so'rovlari vaqtincha to'xtatilgan (429 dan keyin)",
  CONFIG: "Sozlama yetishmaydi (token yoki URL)",
  TIMEOUT: "HEMIS javob bermadi (timeout)",
  NETWORK: "Tarmoq xatosi",
  SERVER_ERROR: "HEMIS server xatosi (5xx)",
  ABORTED: "To'xtatildi",
  stale: "Jarayon to'xtab qolgan (heartbeat yo'q)",
  outside_full_window: "To'liq sinxron oynasidan tashqari (00:00–06:00)",
  CLIENT_ERROR: "HEMIS so'rovni rad etdi (4xx)",
  BAD_RESPONSE: "HEMIS javobi noto'g'ri formatda",
  SYNC_BUSY: "Boshqa sinxron ishlayotgan edi",
  no_tutor_pin: "Tyutorlar uchun PINFL yo'q — biriktirish olinmadi",
  no_hemis_tutors: "HEMIS'da tyutor lavozimidagi xodim topilmadi",
  some_tutors_failed: "Ayrim tyutorlar bo'yicha biriktirish olinmadi",
  shared_groups: "Bir guruh bir nechta tyutorga biriktirilgan",
  deactivation_guard: "Ommaviy o'chirish himoyasi ishladi (yozuvlar o'chirilmadi)",
  no_status_classifier: "Talaba holati klassifikatori yo'q — avval klassifikatorlar",
};

/** Texnik izoh qismlari (`days:102,group_days:36283`) → o'zbekcha nom + bo'shliqli son (D-131). */
const NOTE_PART: Record<string, string> = {
  days: "kunlar",
  group_days: "guruh-kunlar",
  year: "o'quv yili",
  years: "o'quv yillari",
  keys: "kalitlar",
  unmatched_students: "mos kelmagan talabalar",
  employee_tutor_groups: "xodim-tyutor guruhlari",
  tutors: "tyutorlar",
  added: "qo'shildi",
  closed: "yopildi",
  created_tutors: "yangi tyutorlar",
  unmatched_tutors: "mos kelmagan tyutorlar",
  unmatched_groups: "mos kelmagan guruhlar",
};

const groupDigits = (v: string) => (/^\d{4,}$/.test(v) && !/^(19|20)\d{2}$/.test(v) ? v.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") : v);

export function noteText(code: string | null | undefined): string | null {
  if (!code) return null;
  if (NOTE_TEXT[code]) return NOTE_TEXT[code];
  if (!/[:=]/.test(code)) return code;
  return code
    .split(",")
    .map((part) => {
      if (NOTE_TEXT[part]) return NOTE_TEXT[part];
      const m = part.match(/^(?:[a-z_]+:)?([a-z_]+)[:=](.+)$/);
      if (!m || !NOTE_PART[m[1]!]) return part;
      return `${NOTE_PART[m[1]!]}: ${groupDigits(m[2]!)}`;
    })
    .join(" · ");
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} daq ${s % 60} s`;
  return `${Math.floor(m / 60)} soat ${m % 60} daq`;
}

/** Oxirgi yakunlangan run'dan taxminiy yuk (docs/pages §7.4) — run bo'lmasa null. */
export function estimateText(r: SyncRunDto | null): string | null {
  if (!r || r.status === "running" || !r.pagesDone) return null;
  const dur = r.durationMs != null ? ` · ${formatDuration(r.durationMs)}` : "";
  return `oxirgi run: ${r.pagesDone} sahifa · ${r.itemsSeen} yozuv${dur}`;
}

/** Ishlayotgan run'ning o'tgan vaqti (heartbeat yoki hozirgacha). */
export function elapsedMs(startedAt: string | null, now: number): number | null {
  if (!startedAt) return null;
  const t = Date.parse(startedAt);
  return Number.isNaN(t) ? null : Math.max(0, now - t);
}

export type SyncSummary = {
  total: number;
  byState: Record<SyncResourceState, number>;
  runs: { success: number; partial: number; failed: number; other: number };
  tokenInvalid: boolean;
  neverRan: boolean;
};

export function summarize(o: Pick<SyncOverviewDto, "resources" | "runs">): SyncSummary {
  const byState: Record<SyncResourceState, number> = { ok: 0, running: 0, stale: 0, not_synced: 0, failed: 0 };
  for (const r of o.resources) byState[r.state] += 1;
  const runs = { success: 0, partial: 0, failed: 0, other: 0 };
  for (const r of o.runs) {
    if (r.status === "success" || r.status === "partial" || r.status === "failed") runs[r.status] += 1;
    else runs.other += 1;
  }
  // Token holati: eng yangi yakunlangan run 401/403 bilan tugagan bo'lsa
  const lastFinished = o.runs.find((r) => r.status !== "running");
  return {
    total: o.resources.length,
    byState,
    runs,
    tokenInvalid: lastFinished?.status === "failed" && lastFinished.note === "UNAUTHORIZED",
    neverRan: o.runs.length === 0 && o.resources.every((r: SyncResourceDto) => !r.lastRun),
  };
}

/** "Hozir sinxronlash" tugmasi o'chiq bo'lish sababi (null — yoqiq). */
export function runDisabledReason(o: Pick<SyncOverviewDto, "hemisEnabled" | "running" | "hemis">): string | null {
  if (!o.hemisEnabled) return "HEMIS integratsiyasi o'chirilgan (Funksiya kalitlari)";
  if (o.hemis?.circuit === "open") return "HEMIS so'rovlari vaqtincha to'xtatilgan (429) — pauza tugashini kuting";
  if (o.running) return "Boshqa sinxron ketmoqda — tugashini kuting (bir vaqtda bitta run)";
  return null;
}
