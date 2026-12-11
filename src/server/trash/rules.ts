/**
 * D-128 · Savat va o'chirish taqiqi — SOF qoidalar (DB/Next importsiz): servis, UI (tugmani yashirish) va unit testlar bir xil
 * funksiyalarni ishlatadi. Haqiqiy tekshiruv — serverda (`src/server/trash/service.ts` va o'chirish servislari).
 *
 *  - Tasdiqlangan YOKI rad etilgan hujjat (tashrif `review_status`, KPI dalili `status`) va uning fayllari O'CHIRILMAYDI — superadmin uchun ham (409).
 *  - Yakunlangan davr (KPI davri `closed|archived`; tashrif/ota-ona yozuvi sanasi yopilgan chorakka tushsa) — o'chirish ham, tiklash ham yo'q.
 *  - Savatni ko'rish: o'zi o'chirgan yoki o'ziga tegishli (tyutor) yozuvlar; superadmin va admin — hammasi.
 *  - Tiklash: o'chirgan foydalanuvchi, egasi (tyutor) yoki superadmin. Butunlay o'chirish — faqat superadmin.
 */
import type { RbacContext } from "../rbac";

export const TRASH_KINDS = ["visit", "visit_file", "kpi_submission", "kpi_entry", "kpi_file", "parent_contact", "kpi_model_draft"] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];

export const TRASH_KIND_LABEL: Record<TrashKind, string> = {
  visit: "Tashrif",
  visit_file: "Tashrif fayli",
  kpi_submission: "KPI dalili",
  kpi_entry: "KPI dalil yozuvi",
  kpi_file: "KPI dalil fayli",
  parent_contact: "Ota-ona bilan aloqa",
  kpi_model_draft: "KPI model qoralamasi",
};

export function isTrashKind(v: unknown): v is TrashKind {
  return typeof v === "string" && (TRASH_KINDS as readonly string[]).includes(v);
}

/** Server xabari (409) — UI izohi ham shu matn. */
export const LOCKED_DELETE_MESSAGE = "Tasdiqlangan/rad etilgan hujjatni o'chirib bo'lmaydi";
export const PERIOD_CLOSED_DELETE_MESSAGE = "Davr yakunlangan — hujjatni o'chirib bo'lmaydi";
export const PERIOD_CLOSED_RESTORE_MESSAGE = "Davr yakunlangan — tiklab bo'lmaydi";
export const IN_REVIEW_DELETE_MESSAGE = "Ko'rib chiqilayotgan dalilni o'chirib bo'lmaydi — avval qaytarib oling";

const DECIDED = new Set(["approved", "rejected"]);
const CLOSED_PERIOD = new Set(["closed", "archived"]);

/** Tasdiqlangan/rad etilgan → taqiq matni; aks holda null. */
export function decidedBlock(status: string | null | undefined): string | null {
  return status && DECIDED.has(status) ? LOCKED_DELETE_MESSAGE : null;
}

/** Tashrif (yoki xonadon qatorlari): bittasi qaror qilingan bo'lsa — butun xonadon fayllari ham taqiq ostida. */
export function visitDeleteBlock(statuses: readonly (string | null | undefined)[] | string | null | undefined): string | null {
  const arr = Array.isArray(statuses) ? statuses : [statuses as string | null | undefined];
  return arr.some((s) => decidedBlock(s)) ? LOCKED_DELETE_MESSAGE : null;
}

export function isClosedPeriod(status: string | null | undefined): boolean {
  return !!status && CLOSED_PERIOD.has(status);
}

/**
 * KPI dalili (va uning fayli): qaror → taqiq; davr yakunlangan → taqiq; ko'rib chiqilmoqda (`submitted|in_review`) → taqiq;
 * faqat `draft|returned` savatga.
 */
export function submissionDeleteBlock(status: string, periodStatus: string | null | undefined): string | null {
  const d = decidedBlock(status);
  if (d) return d;
  if (isClosedPeriod(periodStatus)) return PERIOD_CLOSED_DELETE_MESSAGE;
  if (status !== "draft" && status !== "returned") return IN_REVIEW_DELETE_MESSAGE;
  return null;
}

type Ctx = Pick<RbacContext, "userId" | "tutorId" | "grants">;

export function isSuperadmin(ctx: Pick<RbacContext, "grants">): boolean {
  return ctx.grants.some((g) => g.role === "superadmin");
}

/** Hamma foydalanuvchilar savatini ko'rish: superadmin va admin. */
export function canSeeAllTrash(ctx: Pick<RbacContext, "grants">): boolean {
  return ctx.grants.some((g) => g.role === "superadmin" || g.role === "admin");
}

export type TrashOwnership = { deletedBy: string | null; ownerTutorId: string | null };

/** Yozuv shu foydalanuvchining savatidami (o'zi o'chirgan yoki o'ziga tegishli). */
export function isOwnTrash(ctx: Ctx, item: TrashOwnership): boolean {
  if (item.deletedBy && item.deletedBy === ctx.userId) return true;
  return !!ctx.tutorId && item.ownerTutorId === ctx.tutorId;
}

export function canViewTrashItem(ctx: Ctx, item: TrashOwnership): boolean {
  return canSeeAllTrash(ctx) || isOwnTrash(ctx, item);
}

/** Tiklash: egasi (o'chirgan yoki tegishli tyutor) yoki superadmin. Admin hammasini ko'radi, lekin begonasini tiklamaydi. */
export function canRestoreTrash(ctx: Ctx, item: TrashOwnership): boolean {
  return isSuperadmin(ctx) || isOwnTrash(ctx, item);
}

/** Butunlay o'chirish — faqat superadmin. */
export function canPurgeTrash(ctx: Pick<RbacContext, "grants">): boolean {
  return isSuperadmin(ctx);
}

export type TrashSettings = { autoPurge: boolean; days: number };
/** Standart: avtomatik tozalash O'CHIQ (fayllar diskda qoladi, faqat superadmin qo'lda). */
export const TRASH_SETTINGS_DEFAULTS: TrashSettings = { autoPurge: false, days: 30 };
export const TRASH_DAYS_MIN = 7;
export const TRASH_DAYS_MAX = 365;

/** Avtomatik tozalash vaqti keldimi (yoqilgan bo'lsa, `days` kundan eski). */
export function purgeDue(deletedAt: Date, now: Date, s: TrashSettings): boolean {
  return s.autoPurge && now.getTime() - deletedAt.getTime() >= s.days * 86_400_000;
}
