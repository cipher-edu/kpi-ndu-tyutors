/**
 * K2 · KPI boshqaruv servislari uchun umumiy yordamchilar: aktyor, ruxsat, audit, kiritish tekshiruvi.
 * Xatolar — `AppError` (ARCH §9.1); xabar o'zbekcha, foydalanuvchiga ko'rsatiladi.
 */
import "server-only";
import { AppError } from "../../http/errors";
import { writeAudit } from "../../auth/audit";
import { hasPermission, type Permission, type RbacContext } from "../../rbac";

export type Actor = RbacContext & { user?: { name?: string | null } | null };

export function need(ctx: Actor, ...perms: Permission[]): void {
  if (!perms.some((p) => hasPermission(ctx, p))) throw new AppError("FORBIDDEN", "Bu amal uchun ruxsat yo'q");
}

export const fail = (message: string, field?: string): never => {
  throw new AppError("VALIDATION", message, field ? { fields: { [field]: message } } : {});
};
export const conflict = (message: string): never => {
  throw new AppError("CONFLICT", message);
};
export const notFound = (message = "Topilmadi"): never => {
  throw new AppError("NOT_FOUND", message);
};
export const badTransition = (message: string): never => {
  throw new AppError("INVALID_TRANSITION", message);
};

export async function audit(ctx: Actor, action: string, entity: string, entityId: string | null, after?: Record<string, unknown>, before?: Record<string, unknown>) {
  await writeAudit({
    action,
    entity,
    entityId,
    actorUserId: ctx.userId,
    actorLabel: ctx.user?.name ?? null,
    actorRoles: ctx.grants.map((g) => g.role),
    after: after ?? null,
    before: before ?? null,
  });
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `YYYY-MM-DD` (haqiqiy sana) yoki xato. */
export function ymd(v: unknown, label: string, field: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!YMD.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`)) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) {
    return fail(`${label}: sana noto'g'ri`, field);
  }
  return s;
}

export function optYmd(v: unknown, label: string, field: string): string | null {
  return typeof v === "string" && v.trim() ? ymd(v, label, field) : null;
}

export function text(v: unknown, label: string, field: string, opts: { min?: number; max?: number } = {}): string {
  const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  const min = opts.min ?? 1;
  const max = opts.max ?? 200;
  if (s.length < min) return fail(min <= 1 ? `${label} majburiy` : `${label}: kamida ${min} belgi`, field);
  if (s.length > max) return fail(`${label}: ko'pi bilan ${max} belgi`, field);
  return s;
}

export function uuid(v: unknown, label: string, field: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!UUID_RE.test(s)) return fail(`${label} tanlanmagan`, field);
  return s;
}

export function num(v: unknown, label: string, field: string, opts: { min?: number; max?: number; step?: number } = {}): number {
  const s = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim().replace(",", ".")) : NaN;
  if (typeof v === "string" && !v.trim()) return fail(`${label} majburiy`, field);
  if (!Number.isFinite(s)) return fail(`${label}: son kiriting`, field);
  if (opts.min !== undefined && s < opts.min) return fail(`${label}: kamida ${opts.min}`, field);
  if (opts.max !== undefined && s > opts.max) return fail(`${label}: ko'pi bilan ${opts.max}`, field);
  if (opts.step && Math.abs(Math.round(s / opts.step) * opts.step - s) > 1e-9) return fail(`${label}: qadam ${opts.step}`, field);
  return s;
}

/** Toshkent bo'yicha bugungi sana. */
export function todayTashkent(now = new Date()): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}

/** `db.execute` natijasi qatorlari (pg va PGlite). */
export function rowsOf<T = Record<string, unknown>>(r: unknown): T[] {
  return ((r as { rows?: T[] }).rows ?? (r as T[])) as T[];
}

export const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
export const nOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
