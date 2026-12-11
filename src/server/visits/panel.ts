/**
 * D-124 · Tashrif modali va tyutor "Tashriflari" bo'limi uchun yordamchi so'rovlar (faqat o'qish):
 *  - `visitHistory` — tashrif tarixi audit jurnalidan (yaratildi / tahrirlandi / qaror: kim, qachon, holat, sabab);
 *  - `pendingCountsByTutor` — tyutorlar ro'yxatidagi "Ko'rib chiqish kerak" ustuni (ko'ruvchining `visits.read` scope'i ichida).
 * Scope: tarix faqat ko'ruvchi o'qiy oladigan tashrif uchun qaytadi (aks holda 404).
 */
import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { auditLog, users } from "../../db/schema/auth";
import { students } from "../../db/schema/students";
import { visits } from "../../db/schema/visits";
import { NotFoundError } from "../http/errors";
import { assertUuid, type Actor } from "../http/service";
import { hasPermission, requirePermission } from "../rbac";
import { visitScopeWhere } from "./service";

export type VisitHistoryItem = {
  at: string;
  /** `create` | `update` | `review` */
  kind: "create" | "update" | "review";
  actorName: string | null;
  /** Qaror: oldingi va yangi holat (`pending|approved|rejected`). */
  from: string | null;
  to: string | null;
  note: string | null;
};

const ACTIONS = { "visit.create": "create", "visit.update": "update", "visit.review": "review" } as const;

export async function visitHistory(actor: Actor, visitId: string): Promise<VisitHistoryItem[]> {
  requirePermission(actor, "visits.read");
  const id = assertUuid(visitId);
  const [ok] = await db
    .select({ id: visits.id })
    .from(visits)
    .innerJoin(students, eq(students.id, visits.studentId))
    .where(and(eq(visits.id, id), isNull(visits.deletedAt), visitScopeWhere(actor)))
    .limit(1);
  if (!ok) throw new NotFoundError("Tashrif topilmadi");
  const rows = await db
    .select({ at: auditLog.at, action: auditLog.action, label: auditLog.actorLabel, name: users.name, before: auditLog.before, after: auditLog.after })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorUserId))
    .where(and(eq(auditLog.entity, "visit"), eq(auditLog.entityId, id), inArray(auditLog.action, Object.keys(ACTIONS))))
    .orderBy(asc(auditLog.at))
    .limit(100);
  return rows.map((r) => {
    const before = (r.before ?? {}) as Record<string, unknown>;
    const after = (r.after ?? {}) as Record<string, unknown>;
    const kind = ACTIONS[r.action as keyof typeof ACTIONS];
    return {
      at: (r.at as Date).toISOString(),
      kind,
      actorName: r.name ?? r.label ?? null,
      from: kind === "review" && typeof before.status === "string" ? before.status : null,
      to: kind === "review" && typeof after.status === "string" ? after.status : null,
      note: kind === "review" && typeof after.note === "string" ? after.note : null,
    };
  });
}

/** Tyutorlar bo'yicha `pending` tashriflar soni (ko'ruvchi scope'i ichida, barcha davr). `visits.read` yo'q → bo'sh. */
export async function pendingCountsByTutor(actor: Actor, tutorIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const ids = [...new Set(tutorIds)].filter(Boolean);
  if (!ids.length || !hasPermission(actor, "visits.read")) return out;
  const rows = await db
    .select({ tutorId: visits.tutorId, n: sql<number>`count(*)::int` })
    .from(visits)
    .innerJoin(students, eq(students.id, visits.studentId))
    .where(and(inArray(visits.tutorId, ids), isNull(visits.deletedAt), eq(visits.reviewStatus, "pending"), visitScopeWhere(actor)))
    .groupBy(visits.tutorId);
  for (const r of rows) out.set(r.tutorId, Number(r.n));
  return out;
}
