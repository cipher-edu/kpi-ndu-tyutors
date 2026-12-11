/**
 * D-120 · Tashriflarni tasdiqlash (`review_status`: pending | approved | rejected).
 *
 *  - Avto-qabul (`autoReviewVisits`): faqat inson qarori bo'lmagan (`reviewed_by IS NULL`) tashriflar — shartlar (`norms-calc.ts`
 *    `evaluateAutoApprove`, sozlama `visits.review` + `visits.far_km`) bajarilsa `approved` + `auto_approved`, aks holda `pending`
 *    va sabablar (`review_flags`). Yaratishda, foto yuklash/o'chirishda va tahrirda chaqiriladi.
 *  - Qo'lda qaror (`reviewVisits`): ruxsat `visits.review` (superadmin hammasi; komissiya — scope; rais; dekan — o'z fakulteti).
 *    Tyutor o'z tashrifini tasdiqlay olmaydi. Rad etish — sabab majburiy; qaror o'zgartirilsa ham sabab majburiy. Tashrif sanasi
 *    yopilgan/arxiv choragiga tushsa — qaror o'zgarmaydi. Xonadon (`household_id`) — bitta qaror hammasiga (ixtiyoriy). Audit.
 */
import "server-only";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { students } from "../../db/schema/students";
import { visits, type VisitReviewStatus } from "../../db/schema/visits";
import { ForbiddenError, NotFoundError, PeriodClosedError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission, resolveScope } from "../rbac";
import { evaluateAutoApprove } from "./norms-calc";
import { canManageNorms, getAutoApproveSettings, LOCKED_PERIOD_STATUSES } from "./norms";
import { visitScopeWhere } from "./service";

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];

/** Avto-qabulni (qayta) baholaydi. Inson qarori bor tashriflarga tegmaydi. Qaytaradi: qabul qilinganlar soni. */
export async function autoReviewVisits(visitIds: string[], now = new Date()): Promise<{ approved: number; pending: number }> {
  const ids = [...new Set(visitIds)];
  if (!ids.length) return { approved: 0, pending: 0 };
  const settings = await getAutoApproveSettings();
  const res = await db.execute(sql`
    select v.id, v.geo_lat, v.geo_lng, v.geo_accuracy_m, v.photo_required, v.geo_flags, v.offline_recorded_at, coalesce(sl.geo_lat, s.geo_lat) s_lat, coalesce(sl.geo_lng, s.geo_lng) s_lng,
      (select count(*)::int from visit_files vf join files f on f.id = vf.file_id and f.deleted_at is null
        where vf.visit_id = v.id and vf.kind = 'photo' and vf.source = 'live_camera') live_photos,
      (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from visit_files vf join files f on f.id = vf.file_id and f.deleted_at is null -- D-128: savatdagi fayl hisoblanmaydi
        cross join lateral jsonb_array_elements_text(coalesce(vf.capture_flags, '[]'::jsonb)) x
        where vf.visit_id = v.id) capture_flags
      from visits v join students s on s.id = v.student_id
      left join student_living sl on sl.student_id = s.id -- D-125: ERP yashash nuqtasi ustun
     where v.id in (${sql.join(
       ids.map((x) => sql`${x}::uuid`),
       sql`, `,
     )}) and v.deleted_at is null and v.reviewed_by is null
       and not exists (select 1 from kpi_periods p where p.deleted_at is null and p.kind = 'quarter' and p.status in ('closed', 'archived')
         and (v.visited_at + interval '5 hours')::date between p.starts_on and p.ends_on)`);
  let approved = 0;
  let pending = 0;
  for (const r of rowsOf(res)) {
    const geo = r.geo_lat != null && r.geo_lng != null ? { lat: Number(r.geo_lat), lng: Number(r.geo_lng), accuracyM: r.geo_accuracy_m == null ? null : Number(r.geo_accuracy_m) } : null;
    const studentGeo = r.s_lat != null && r.s_lng != null ? { lat: Number(r.s_lat), lng: Number(r.s_lng) } : null;
    const e = evaluateAutoApprove(
      {
        geo,
        studentGeo,
        photoRequired: r.photo_required === true,
        livePhotos: Number(r.live_photos ?? 0),
        geoFlags: Array.isArray(r.geo_flags) ? (r.geo_flags as string[]) : [],
        captureFlags: Array.isArray(r.capture_flags) ? (r.capture_flags as string[]) : [],
        offlineSync: r.offline_recorded_at != null,
      },
      settings,
    );
    await db
      .update(visits)
      .set({ reviewStatus: e.approve ? "approved" : "pending", autoApproved: e.approve, reviewedAt: e.approve ? now : null, reviewFlags: e.reasons, reviewNote: null })
      .where(and(eq(visits.id, String(r.id)), isNull(visits.reviewedBy)));
    if (e.approve) approved++;
    else pending++;
  }
  // D-126: qabul qilingan tashrifga akt (raqam + QR) avtomatik beriladi.
  if (approved) await import("./acts").then((m) => m.ensureVisitActs(ids)).catch(() => undefined);
  return { approved, pending };
}

/** Tashrif qaysi kpi choragiga tushadi va u yopilganmi. */
export async function lockedPeriodOf(visitedAt: Date): Promise<string | null> {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(visitedAt);
  const r = rowsOf(
    await db.execute(sql`select name from kpi_periods where deleted_at is null and kind = 'quarter' and starts_on <= ${day}::date and ends_on >= ${day}::date
      and status in (${sql.join(
        LOCKED_PERIOD_STATUSES.map((s) => sql`${s}`),
        sql`, `,
      )}) limit 1`),
  );
  return r[0] ? String(r[0].name) : null;
}

/** Tasdiqlash scope'i (talaba fakulteti). */
export function reviewScopeWhere(actor: Actor): SQL | undefined {
  const s = resolveScope(actor, "visits.review");
  if (s.kind === "all") return undefined;
  if (s.kind === "none" || !s.facultyIds.length) return sql`false`;
  return inArray(students.facultyId, s.facultyIds);
}

export function canReview(actor: Actor): boolean {
  return hasPermission(actor, "visits.review");
}

export const ReviewInput = z
  .object({
    ids: z.array(z.string().uuid()).min(1, "Tashrif tanlanmagan").max(500, "Ko'pi bilan 500 ta"),
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(500, "Ko'pi bilan 500 belgi").nullable().optional(),
    /** Xonadon bo'yicha: shu xonadondagi barcha tashriflarga ham (standart true). */
    household: z.boolean().optional(),
  })
  .strict();
export type ReviewInput = z.infer<typeof ReviewInput>;

export type ReviewResult = { updated: number; skipped: { id: string; reason: string }[] };

export async function reviewVisits(actor: Actor, input: unknown, meta: RequestMeta = {}, now = new Date()): Promise<ReviewResult> {
  requirePermission(actor, "visits.review");
  const p = ReviewInput.safeParse(input);
  if (!p.success) throw new ValidationError(p.error.issues[0]?.message ?? "Noto'g'ri so'rov", { [String(p.error.issues[0]?.path[0] ?? "ids")]: p.error.issues[0]?.message ?? "" });
  const { decision } = p.data;
  const note = p.data.note?.trim() || null;
  if (decision === "rejected" && (!note || note.length < 5)) throw new ValidationError("Rad etish sababini yozing (kamida 5 belgi)", { note: "Sabab majburiy (kamida 5 belgi)" });
  let ids = p.data.ids;
  if (p.data.household !== false) {
    const hh = await db
      .select({ householdId: visits.householdId })
      .from(visits)
      .where(and(inArray(visits.id, ids), sql`${visits.householdId} is not null`));
    const hids = [...new Set(hh.map((x) => x.householdId!).filter(Boolean))];
    if (hids.length) {
      const more = await db.select({ id: visits.id }).from(visits).where(and(inArray(visits.householdId, hids), isNull(visits.deletedAt)));
      ids = [...new Set([...ids, ...more.map((x) => x.id)])];
    }
  }
  const rows = await db
    .select({ id: visits.id, tutorId: visits.tutorId, status: visits.reviewStatus, reviewedBy: visits.reviewedBy, visitedAt: visits.visitedAt, facultyId: students.facultyId, studentId: visits.studentId })
    .from(visits)
    .innerJoin(students, eq(students.id, visits.studentId))
    .where(and(inArray(visits.id, ids), isNull(visits.deletedAt), visitScopeWhere(actor), reviewScopeWhere(actor)));
  if (!rows.length) throw new NotFoundError("Tashrif topilmadi");
  const skipped: ReviewResult["skipped"] = [];
  let updated = 0;
  const single = p.data.ids.length === 1 && rows.length === 1;
  for (const r of rows) {
    if (actor.tutorId && r.tutorId === actor.tutorId) {
      if (single) throw new ForbiddenError("O'z tashrifingizni tasdiqlay olmaysiz");
      skipped.push({ id: r.id, reason: "own" });
      continue;
    }
    const locked = await lockedPeriodOf(r.visitedAt);
    if (locked) {
      if (single) throw new PeriodClosedError(`"${locked}" yopilgan — qarorni o'zgartirib bo'lmaydi`);
      skipped.push({ id: r.id, reason: "period_closed" });
      continue;
    }
    const prev = r.status as VisitReviewStatus;
    if (prev === decision && r.reviewedBy) {
      skipped.push({ id: r.id, reason: "same" });
      continue;
    }
    // Inson qarorini o'zgartirish (yoki avto-qabulni rad etish) — sabab majburiy.
    if ((r.reviewedBy || prev !== "pending") && prev !== decision && (!note || note.length < 5)) {
      if (single) throw new ValidationError("Qarorni o'zgartirish sababini yozing (kamida 5 belgi)", { note: "Sabab majburiy" });
      skipped.push({ id: r.id, reason: "note_required" });
      continue;
    }
    await db
      .update(visits)
      .set({ reviewStatus: decision, reviewedBy: actor.userId, reviewedAt: now, reviewNote: note, autoApproved: false })
      .where(eq(visits.id, r.id));
    await audit(actor, { action: "visit.review", entity: "visit", entityId: r.id, facultyId: r.facultyId, before: { status: prev, reviewed: !!r.reviewedBy }, after: { status: decision, note } }, meta);
    updated++;
  }
  // D-126: qabul qilinganlarga akt (rad etilganda mavjud akt "bekor" ko'rinadi — holat tashrifdan hisoblanadi).
  if (decision === "approved" && updated) await import("./acts").then((m) => m.ensureVisitActs(rows.map((r) => r.id))).catch(() => undefined);
  return { updated, skipped };
}

/** Menyu badge / tab soni: scope ichidagi `pending` tashriflar. */
export async function countPendingVisits(actor: Actor): Promise<number> {
  if (!hasPermission(actor, "visits.read")) return 0;
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(visits)
    .innerJoin(students, eq(students.id, visits.studentId))
    .where(and(isNull(visits.deletedAt), eq(visits.reviewStatus, "pending"), visitScopeWhere(actor)));
  return Number(r?.n ?? 0);
}

/** Sozlamalar o'zgargach: inson qarori yo'q barcha tashriflarni shartlar bo'yicha qayta baholash. */
export async function reevaluateAutoReview(actor: Actor, meta: RequestMeta = {}): Promise<{ approved: number; pending: number }> {
  if (!canManageNorms(actor)) throw new ForbiddenError("Ruxsat yo'q");
  const rows = await db
    .select({ id: visits.id })
    .from(visits)
    .where(and(isNull(visits.deletedAt), isNull(visits.reviewedBy)));
  let approved = 0;
  let pending = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const r = await autoReviewVisits(rows.slice(i, i + 200).map((x) => x.id));
    approved += r.approved;
    pending += r.pending;
  }
  await audit(actor, { action: "visits.review.reevaluate", entity: "visit", entityId: null, after: { approved, pending } }, meta);
  return { approved, pending };
}
