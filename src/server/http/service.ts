/**
 * B3 · Domen servislari uchun umumiy yordamchilar (`http/index` dan eksport QILINMAYDI — u Edge-xavfsiz qoladi).
 * Servis imzosi: `fn(actor, input, meta?)` — Route Handler va Server Action bir xil chaqiradi (§2).
 */
import "server-only";
import { writeAudit } from "../auth/audit";
import type { RbacContext } from "../rbac";
import { ipFromHeaders } from "../security/ip";
import { NotFoundError } from "./errors";
import { UUID_RE } from "./validation";

/** Servis aktori: B2 `SessionContext` (yoki testda minimal RbacContext + user). */
export type Actor = RbacContext & { user?: { name?: string | null; login?: string | null } };

/** Audit uchun so'rov ma'lumotlari (ixtiyoriy). */
export type RequestMeta = { requestId?: string | null; ip?: string | null; userAgent?: string | null };

export function requestMeta(req: Request, requestId: string): RequestMeta {
  return { requestId, ip: ipFromHeaders(req.headers), userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null };
}

/** Yo'l parametridagi id uuid bo'lmasa — 404 (mavjudlik oshkor qilinmaydi, 400 emas). */
export function assertUuid(id: string | undefined | null): string {
  if (!id || !UUID_RE.test(id)) throw new NotFoundError();
  return id.toLowerCase();
}

export async function audit(
  actor: Actor,
  e: { action: string; entity: string; entityId?: string | null; facultyId?: string | null; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null },
  meta: RequestMeta = {},
): Promise<void> {
  await writeAudit({
    ...e,
    actorUserId: actor.userId,
    actorLabel: actor.user?.name ?? actor.user?.login ?? null,
    actorRoles: [...new Set(actor.grants.map((g) => g.role))],
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
    requestId: meta.requestId ?? null,
  });
}

/** Toshkent vaqti bo'yicha joriy o'quv yili boshi (1-sentabr, 00:00 +05:00). */
export function academicYearStart(now: Date = new Date()): Date {
  const t = new Date(now.getTime() + 5 * 3600_000); // UTC+5 (DST yo'q)
  const y = t.getUTCMonth() >= 8 ? t.getUTCFullYear() : t.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 8, 1) - 5 * 3600_000);
}

/** Sana `YYYY-MM-DD` (Toshkent). */
export function tashkentDate(d: Date = new Date()): string {
  return new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}
