/** B1 — sinxronlash tiplari (ARCHITECTURE §10.2). Sof modul: DB/HEMIS importi yo'q. */

/**
 * Resurslar. `tutor_links` = tyutor↔talaba (tutor_groups, tutor_students).
 * SOURCE-MAP §2: `student_status` (E6, `_student_status=-1&updated_at_from`), `status_events` (E7 meta-log),
 * `student_gpa` (E8), `attendance` (E10 + E11), `contracts` (E13).
 */
export const SYNC_RESOURCES = [
  "departments",
  "groups",
  "classifiers",
  "employees",
  "students",
  "tutor_links",
  "student_status",
  "status_events",
  "student_gpa",
  "attendance",
  "contracts",
] as const;
export type SyncResource = (typeof SYNC_RESOURCES)[number];

/**
 * `sync:all` — §10.2 tartibi bilan ketma-ket (classifiers alohida jadvalda). Yangi (E6–E13) resurslar asosiy
 * zanjirdan KEYIN: ular ma'lumotnoma/talabalarga tayanadi va xatosi asosiy kesh yangilanishini to'xtatmaydi.
 */
export const SYNC_CHAIN: readonly SyncResource[] = [
  "departments",
  "groups",
  "employees",
  "students",
  "student_status",
  "tutor_links",
  "status_events",
  "student_gpa",
  "attendance",
  "contracts",
];

export type SyncMode = "full" | "incremental";
export type SyncTrigger = "cron" | "manual" | "retry";

export type SyncCounters = {
  pagesDone: number;
  itemsSeen: number;
  itemsUpserted: number;
  itemsDeactivated: number;
  errorsCount: number;
};

export type SyncResult = SyncCounters & {
  runId: string | null;
  resource: SyncResource;
  mode: SyncMode;
  status: "success" | "partial" | "failed" | "skipped";
  /** Sabab (skipped / partial) — PII'siz qisqa kod. */
  note?: string;
};

export const emptyCounters = (): SyncCounters => ({
  pagesDone: 0,
  itemsSeen: 0,
  itemsUpserted: 0,
  itemsDeactivated: 0,
  errorsCount: 0,
});

/** Inkremental kursor overlap (§10.2: `last_success − 10 daq`). */
export const INCREMENTAL_OVERLAP_MS = 10 * 60_000;
/** HEMIS `limit` yuqori chegarasi. */
export const PAGE_LIMIT = 200;
/** `running` run heartbeat'i shundan eski bo'lsa — jarayon o'lgan deb hisoblanadi. */
export const STALE_RUN_MS = 15 * 60_000;
/** To'liq sinxron oynasi (BRIEF 3), Asia/Tashkent soatlari: [00:00, 06:00) — D-74. */
/** D-74: tungi to'liq sinxron 00:00 da boshlanadi (Asia/Tashkent) — oyna 00:00–06:00. */
export const FULL_WINDOW = { fromHour: 0, toHour: 6 } as const;
