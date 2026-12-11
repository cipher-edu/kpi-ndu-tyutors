/**
 * K2 · KPI davrlari (`/kpi/periods`, ARCH §8.3, KP P4). Holat mashinasi:
 *   draft ─open─▶ open ─to_review─▶ review ─close (chair)─▶ closed ─archive─▶ archived
 *                                      ▲──────reopen (superadmin, sabab ≥ 20)──┘
 * - Ochishda qatnashuvchilar QOTIRILADI (`kpi_participants.student_count` — o'sha paytdagi faol biriktirishlar, §5.1 [T]).
 * - Ochilgach versiya/og'irlik o'zgarmaydi (o'zgarish faqat keyingi davrdan, NORMATIVE §8).
 * - Sanalar teskari/ustma-ust bo'lmaydi (bir xil `kind` ichida; chorak — yil davri ichida).
 * - Yopishda `kpi_results.status = final` (K1 jadvali), qayta ochishda `provisional`.
 * Jurnal — `audit_log` (`entity = 'kpi_period'`).
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../../db/client";
import { kpiModels, kpiModelVersions, kpiParticipants, kpiPeriods, kpiWeightSets, type KpiPeriodStatus } from "../../../db/schema/kpi";
import { auditLog } from "../../../db/schema/auth";
import { appSettings } from "../../../db/schema/settings";
import { hasPermission } from "../../rbac";
import { audit, badTransition, conflict, fail, n, need, notFound, rowsOf, text, todayTashkent, uuid, ymd, type Actor } from "./common";

export type PeriodAction = "open" | "to_review" | "close" | "archive" | "reopen";

export const PERIOD_ACTIONS: Record<PeriodAction, { from: KpiPeriodStatus[]; to: KpiPeriodStatus; label: string }> = {
  open: { from: ["draft"], to: "open", label: "Davrni ochish" },
  to_review: { from: ["open"], to: "review", label: "Ko'rib chiqishga o'tkazish" },
  close: { from: ["review"], to: "closed", label: "Davrni yopish" },
  archive: { from: ["closed"], to: "archived", label: "Arxivlash" },
  reopen: { from: ["closed"], to: "review", label: "Qayta ochish" },
};

export type PeriodRow = {
  id: string;
  name: string;
  kind: "quarter" | "year";
  parentId: string | null;
  parentName: string | null;
  startsOn: string;
  endsOn: string;
  submitDeadline: string | null;
  status: KpiPeriodStatus;
  aVersionId: string | null;
  aLabel: string | null;
  bVersionId: string | null;
  bLabel: string | null;
  weightSetId: string | null;
  weights: { wA: number; wB: number; name: string } | null;
  participants: number;
  submissions: { total: number; reviewed: number };
  closedAt: string | null;
  version: number;
};

const versionLabel = sql<string>`(select m.name->>'uz' || ' · v' || v.version_no from kpi_model_versions v join kpi_models m on m.id = v.model_id where v.id = `;

export async function listPeriodsAdmin(): Promise<PeriodRow[]> {
  const r = rowsOf(
    await db.execute(sql`
      select p.*, par.name as parent_name,
        ${versionLabel}p.a_version_id) as a_label,
        ${versionLabel}p.b_version_id) as b_label,
        w.w_a, w.w_b, w.name as w_name,
        (select count(*)::int from kpi_participants kp where kp.period_id = p.id and kp.included) as participants,
        (select count(*)::int from kpi_submissions s where s.period_id = p.id and s.deleted_at is null and s.status <> 'draft') as sub_total,
        (select count(*)::int from kpi_submissions s where s.period_id = p.id and s.deleted_at is null and s.status in ('approved','rejected')) as sub_reviewed
      from kpi_periods p
      left join kpi_periods par on par.id = p.parent_id
      left join kpi_weight_sets w on w.id = p.weight_set_id
      where p.deleted_at is null
      order by p.starts_on desc, p.kind desc, p.name`),
  );
  return r.map(toRow);
}

function toRow(x: Record<string, unknown>): PeriodRow {
  const d = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : "");
  const ts = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : null);
  return {
    id: String(x.id),
    name: String(x.name),
    kind: x.kind === "year" ? "year" : "quarter",
    parentId: (x.parent_id as string | null) ?? null,
    parentName: (x.parent_name as string | null) ?? null,
    startsOn: d(x.starts_on),
    endsOn: d(x.ends_on),
    submitDeadline: ts(x.submit_deadline),
    status: x.status as KpiPeriodStatus,
    aVersionId: (x.a_version_id as string | null) ?? null,
    aLabel: (x.a_label as string | null) ?? null,
    bVersionId: (x.b_version_id as string | null) ?? null,
    bLabel: (x.b_label as string | null) ?? null,
    weightSetId: (x.weight_set_id as string | null) ?? null,
    weights: x.weight_set_id ? { wA: n(x.w_a), wB: n(x.w_b), name: String(x.w_name ?? "") } : null,
    participants: n(x.participants),
    submissions: { total: n(x.sub_total), reviewed: n(x.sub_reviewed) },
    closedAt: ts(x.closed_at),
    version: n(x.version),
  };
}

export async function getPeriodRow(id: string): Promise<PeriodRow | null> {
  return (await listPeriodsAdmin()).find((p) => p.id === id) ?? null;
}

/* ═════════════════ Yaratish / o'chirish ═════════════════ */

export type CreatePeriodInput = {
  name: unknown;
  kind: unknown;
  parentId?: unknown;
  startsOn: unknown;
  endsOn: unknown;
  submitDeadline: unknown;
  aVersionId: unknown;
  bVersionId?: unknown;
  weightSetId?: unknown;
};

/** Topshirish muddati sanasi → 18:00 Asia/Tashkent (ARCH §8.2 kun oxiri). */
export const deadlineTs = (d: string) => new Date(`${d}T18:00:00+05:00`);

async function publishedVersion(id: string, part: "A" | "B", field: string) {
  const [v] = await db
    .select({ id: kpiModelVersions.id, status: kpiModelVersions.status, part: kpiModels.part })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(eq(kpiModelVersions.id, id))
    .limit(1);
  if (!v || v.part !== part) return fail(`${part}-blok versiyasi topilmadi`, field);
  if (v.status !== "published") return fail(`${part}-blok versiyasi nashr qilinmagan`, field);
  return v.id;
}

/** Bir xil turdagi davrlar bilan kesishma (o'chirilmagan). */
async function overlapping(kind: string, startsOn: string, endsOn: string, exceptId?: string) {
  const conds = [isNull(kpiPeriods.deletedAt), eq(kpiPeriods.kind, kind), sql`${kpiPeriods.startsOn} <= ${endsOn}`, sql`${kpiPeriods.endsOn} >= ${startsOn}`];
  if (exceptId) conds.push(ne(kpiPeriods.id, exceptId));
  const [p] = await db.select({ name: kpiPeriods.name, s: kpiPeriods.startsOn, e: kpiPeriods.endsOn }).from(kpiPeriods).where(and(...conds)).limit(1);
  return p ?? null;
}

const fmt = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

export async function createPeriod(ctx: Actor, input: CreatePeriodInput): Promise<{ id: string }> {
  need(ctx, "kpi.periods.manage");
  const name = text(input.name, "Nomi", "name", { max: 120 });
  const kind = input.kind === "year" ? "year" : input.kind === "quarter" ? "quarter" : fail("Turi tanlanmagan", "kind");
  const startsOn = ymd(input.startsOn, "Boshlanish", "startsOn");
  const endsOn = ymd(input.endsOn, "Tugash", "endsOn");
  if (endsOn < startsOn) return fail("Tugash sanasi boshlanishdan oldin bo'lmaydi", "endsOn");
  const deadline = ymd(input.submitDeadline, "Topshirish muddati", "submitDeadline");
  if (deadline < endsOn) return fail("Topshirish muddati davr tugashidan oldin bo'lmaydi", "submitDeadline");
  const aVersionId = await publishedVersion(uuid(input.aVersionId, "A-blok versiyasi", "aVersionId"), "A", "aVersionId");
  const bRaw = typeof input.bVersionId === "string" && input.bVersionId ? input.bVersionId : null;
  const bVersionId = bRaw ? await publishedVersion(uuid(bRaw, "B-blok versiyasi", "bVersionId"), "B", "bVersionId") : null;
  const wRaw = typeof input.weightSetId === "string" && input.weightSetId ? uuid(input.weightSetId, "Og'irliklar", "weightSetId") : null;
  let weightSetId: string | null = null;
  if (wRaw) {
    const [w] = await db.select().from(kpiWeightSets).where(eq(kpiWeightSets.id, wRaw)).limit(1);
    if (!w) return fail("Og'irliklar to'plami topilmadi", "weightSetId");
    if (n(w.wB) > 0 && !bVersionId) return fail("wB > 0 bo'lgan to'plam uchun B-blok versiyasi tanlanishi kerak", "weightSetId");
    weightSetId = w.id;
  }
  // D-123: ish beruvchi mezonlari alohida 100 ballik shkala — og'irliklar ("Umumiy") ixtiyoriy.
  if (bVersionId) await assertNoCodeClash(aVersionId, bVersionId);
  let parentId: string | null = null;
  if (kind === "quarter" && typeof input.parentId === "string" && input.parentId) {
    const [par] = await db.select().from(kpiPeriods).where(and(eq(kpiPeriods.id, uuid(input.parentId, "Ota davr", "parentId")), isNull(kpiPeriods.deletedAt))).limit(1);
    if (!par || par.kind !== "year") return fail("Ota davr — yillik davr bo'lishi kerak", "parentId");
    if (startsOn < par.startsOn || endsOn > par.endsOn) return fail(`Chorak yil davri ichida bo'lishi kerak (${fmt(par.startsOn)}–${fmt(par.endsOn)})`, "startsOn");
    parentId = par.id;
  }
  const clash = await overlapping(kind, startsOn, endsOn);
  if (clash) return conflict(`"${clash.name}" bilan kesishadi (${fmt(clash.s)}–${fmt(clash.e)})`);
  const [r] = await db
    .insert(kpiPeriods)
    .values({ name, kind, parentId, startsOn, endsOn, submitDeadline: deadlineTs(deadline), aVersionId, bVersionId, weightSetId, status: "draft" })
    .returning({ id: kpiPeriods.id });
  await audit(ctx, "kpi.period.create", "kpi_period", r.id, { name, kind, startsOn, endsOn, deadline, aVersionId, bVersionId, weightSetId });
  return r;
}

/** A va B versiyalarida bir xil mezon kodi bo'lmasligi kerak (dalil/e'tiroz mezon kodi bo'yicha bog'lanadi). */
async function assertNoCodeClash(aVersionId: string, bVersionId: string): Promise<void> {
  const rows = rowsOf<{ code: string }>(
    await db.execute(sql`select c.code from kpi_criteria c join kpi_blocks b on b.id = c.block_id where b.version_id = ${aVersionId}
      intersect select c.code from kpi_criteria c join kpi_blocks b on b.id = c.block_id where b.version_id = ${bVersionId}`),
  );
  if (rows.length) fail(`Ish beruvchi modelida nizom mezon kodlari takrorlangan: ${rows.map((r) => r.code).slice(0, 5).join(", ")} — kodlarni o'zgartirib yangi versiya nashr qiling`, "bVersionId");
}

/**
 * D-123: davrga ish beruvchi modeli versiyasi va (ixtiyoriy) "Umumiy" og'irliklar to'plamini biriktirish.
 * Faqat `draft` yoki `open` davr; ish beruvchi mezonlari bo'yicha dalil/e'tiroz bor bo'lsa versiyani almashtirib/olib bo'lmaydi.
 * Natijalar keyingi qayta hisobda yangilanadi.
 */
export async function setPeriodEmployer(ctx: Actor, periodId: unknown, input: { bVersionId?: unknown; weightSetId?: unknown }): Promise<void> {
  need(ctx, "kpi.periods.manage");
  const id = uuid(periodId, "Davr", "periodId");
  const [p] = await db.select().from(kpiPeriods).where(and(eq(kpiPeriods.id, id), isNull(kpiPeriods.deletedAt))).limit(1);
  if (!p) return notFound("Davr topilmadi");
  if (p.status !== "draft" && p.status !== "open") return badTransition("Ish beruvchi modeli faqat qoralama yoki ochiq davrda o'zgartiriladi");
  const bRaw = typeof input.bVersionId === "string" && input.bVersionId ? input.bVersionId : null;
  const bVersionId = bRaw ? await publishedVersion(uuid(bRaw, "Ish beruvchi modeli versiyasi", "bVersionId"), "B", "bVersionId") : null;
  const wRaw = typeof input.weightSetId === "string" && input.weightSetId ? uuid(input.weightSetId, "Og'irliklar", "weightSetId") : null;
  let weightSetId: string | null = null;
  if (wRaw) {
    const [w] = await db.select().from(kpiWeightSets).where(eq(kpiWeightSets.id, wRaw)).limit(1);
    if (!w) return fail("Og'irliklar to'plami topilmadi", "weightSetId");
    if (n(w.wB) > 0 && !bVersionId) return fail("Umumiy ball uchun avval ish beruvchi modeli versiyasini tanlang", "weightSetId");
    weightSetId = w.id;
  }
  if (bVersionId && p.aVersionId) await assertNoCodeClash(p.aVersionId, bVersionId);
  if (p.bVersionId && p.bVersionId !== bVersionId) {
    const [used] = rowsOf<{ c: number }>(
      await db.execute(sql`select count(*)::int c from kpi_submissions s join kpi_criteria c on c.id = s.criterion_id join kpi_blocks b on b.id = c.block_id
        where s.period_id = ${id} and s.deleted_at is null and b.version_id = ${p.bVersionId}`),
    );
    if (n(used?.c) > 0) return conflict(`Ish beruvchi mezonlari bo'yicha ${n(used?.c)} ta dalil/e'tiroz bor — versiyani almashtirib bo'lmaydi`);
  }
  if (p.bVersionId === bVersionId && p.weightSetId === weightSetId) return;
  await db.update(kpiPeriods).set({ bVersionId, weightSetId, version: sql`${kpiPeriods.version} + 1` }).where(eq(kpiPeriods.id, id));
  await audit(ctx, "kpi.period.employer", "kpi_period", id, { bVersionId, weightSetId }, { bVersionId: p.bVersionId, weightSetId: p.weightSetId });
}

export async function deleteDraftPeriod(ctx: Actor, periodId: unknown): Promise<void> {
  need(ctx, "kpi.periods.manage");
  const id = uuid(periodId, "Davr", "periodId");
  const [p] = await db.select().from(kpiPeriods).where(and(eq(kpiPeriods.id, id), isNull(kpiPeriods.deletedAt))).limit(1);
  if (!p) return notFound("Davr topilmadi");
  if (p.status !== "draft") return badTransition("Faqat qoralama davrni o'chirish mumkin");
  const [child] = await db.select({ id: kpiPeriods.id }).from(kpiPeriods).where(and(eq(kpiPeriods.parentId, id), isNull(kpiPeriods.deletedAt))).limit(1);
  if (child) return conflict("Bu yil davriga choraklar biriktirilgan — avval ularni o'chiring");
  await db.update(kpiPeriods).set({ deletedAt: new Date() }).where(eq(kpiPeriods.id, id));
  await audit(ctx, "kpi.period.delete", "kpi_period", id, { name: p.name });
}

/* ═════════════════ Qatnashuvchilar va tekshiruvlar ═════════════════ */

export type ParticipantRow = {
  tutorId: string;
  fullName: string;
  faculty: string | null;
  studentCount: number;
  currentStudents: number;
  groups: number;
  normMin: number;
  normMax: number;
  included: boolean;
  reason: string | null;
};

async function groupsMax(): Promise<number> {
  const [row] = await db.select({ v: appSettings.value }).from(appSettings).where(eq(appSettings.key, "monitoring.zones")).limit(1);
  const v = (row?.v ?? {}) as { load?: { groupsMax?: unknown } };
  const g = Number(v.load?.groupsMax);
  return Number.isFinite(g) && g > 0 ? g : 15; // D-89 standarti
}

/** Davr ochilmagan bo'lsa — nomzodlar (joriy holat); ochilgan bo'lsa — qotirilgan ro'yxat + joriy son (Δ). */
export async function listParticipants(periodId: string, status: KpiPeriodStatus): Promise<ParticipantRow[]> {
  const frozen = status !== "draft";
  const r = rowsOf(
    await db.execute(sql`
      with cur as (
        select t.id as tutor_id,
          (select count(*)::int from tutor_students ts where ts.tutor_id = t.id and ts.valid_to is null) as students,
          (select count(*)::int from tutor_groups tg where tg.tutor_id = t.id and tg.valid_to is null) as groups
        from tutors t
      )
      select t.id, e.full_name, d.name->>'uz' as faculty, t.norm_min, t.norm_max, cur.students, cur.groups,
        kp.student_count, kp.included, kp.reason
      from tutors t
      join employees e on e.id = t.employee_id
      left join departments d on d.id = t.faculty_id
      join cur on cur.tutor_id = t.id
      left join kpi_participants kp on kp.period_id = ${periodId} and kp.tutor_id = t.id
      where ${frozen ? sql`kp.tutor_id is not null` : sql`t.active and t.kpi_participant and (cur.students > 0 or cur.groups > 0)`}
      order by e.full_name, t.id`),
  );
  return r.map((x) => ({
    tutorId: String(x.id),
    fullName: String(x.full_name),
    faculty: (x.faculty as string | null) ?? null,
    studentCount: frozen ? n(x.student_count) : n(x.students),
    currentStudents: n(x.students),
    groups: n(x.groups),
    normMin: n(x.norm_min),
    normMax: n(x.norm_max),
    included: frozen ? x.included === true : true,
    reason: (x.reason as string | null) ?? null,
  }));
}

export type CheckItem = { key: string; ok: boolean; level: "block" | "warn" | "confirm"; text: string };

export async function openChecklist(p: PeriodRow): Promise<{ items: CheckItem[]; overloaded: ParticipantRow[] }> {
  const parts = await listParticipants(p.id, "draft");
  const gMax = await groupsMax();
  const overloaded = parts.filter((x) => x.studentCount > x.normMax || x.groups > gMax);
  const today = todayTashkent();
  const [surveyCnt] = rowsOf<{ c: number }>(await db.execute(sql`select count(*)::int as c from surveys where period_id = ${p.id} and status <> 'draft'`));
  const [sync] = rowsOf<{ at: string | null }>(await db.execute(sql`select max(finished_at) as at from sync_runs where status in ('success','partial')`));
  const syncAgeH = sync?.at ? (Date.now() - new Date(sync.at).getTime()) / 3600_000 : null;
  const items: CheckItem[] = [
    { key: "a_version", ok: !!p.aVersionId, level: "block", text: p.aLabel ? `A-blok: ${p.aLabel} (nashr qilingan)` : "A-blok versiyasi tanlanmagan" },
    {
      key: "weights",
      ok: true,
      level: "warn",
      text: p.bVersionId
        ? p.weights
          ? `Ish beruvchi: ${p.bLabel ?? "—"}; Umumiy = Nizom × ${p.weights.wA} + Ish beruvchi × ${p.weights.wB}`
          : `Ish beruvchi: ${p.bLabel ?? "—"} — alohida 100 ballik natija (Umumiy hisoblanmaydi)`
        : "Ish beruvchi modeli biriktirilmagan — faqat Nizom (100)",
    },
    { key: "participants", ok: parts.length > 0, level: "block", text: parts.length ? `Qatnashuvchilar: ${parts.length} tyutor (faol biriktirishlari bor)` : "Qatnashuvchi tyutor yo'q — HEMIS sinxroni (tyutor ↔ guruh) bajarilmagan" },
    { key: "dates", ok: p.endsOn >= today || p.status !== "draft", level: "warn", text: p.endsOn < today ? `Davr tugagan (${fmt(p.endsOn)}) — kechiktirib ochilmoqda` : `Sanalar: ${fmt(p.startsOn)}–${fmt(p.endsOn)}` },
    {
      key: "overload",
      ok: overloaded.length === 0,
      level: "confirm",
      text: overloaded.length ? `${overloaded.length} tyutorda yuklama me'yordan ortiq (talabalar > me'yor yoki guruhlar > ${gMax}) — ro'yxatni ko'rib chiqdim` : "Yuklama anomaliyalari yo'q",
    },
    { key: "sync", ok: syncAgeH !== null && syncAgeH <= 24, level: "warn", text: syncAgeH === null ? "Sinxronlanmagan: HEMIS sinxroni hali bajarilmagan" : `HEMIS sinxroni ${Math.round(syncAgeH)} soat oldin` },
    { key: "survey", ok: n(surveyCnt?.c) > 0, level: "warn", text: n(surveyCnt?.c) ? "Talabalar so'rovnomasi biriktirilgan" : "So'rovnoma yo'q — so'rovnoma mezoni (501 VII / 656 1.3) 0 ball oladi" },
  ];
  return { items, overloaded };
}

export async function closeChecklist(p: PeriodRow): Promise<CheckItem[]> {
  const [s] = rowsOf<{ pending: number; flags: number; results: number }>(
    await db.execute(sql`select
      (select count(*)::int from kpi_submissions where period_id = ${p.id} and deleted_at is null and status in ('submitted','in_review','returned')) as pending,
      (select count(*)::int from kpi_flags where period_id = ${p.id} and deleted_at is null and status = 'proposed') as flags,
      (select count(*)::int from kpi_results where period_id = ${p.id}) as results`),
  );
  const deadlinePassed = p.submitDeadline ? new Date(p.submitDeadline).getTime() <= Date.now() : true;
  return [
    { key: "deadline", ok: deadlinePassed, level: "warn", text: deadlinePassed ? "Topshirish muddati o'tgan" : "Topshirish muddati hali o'tmagan" },
    { key: "pending", ok: n(s?.pending) === 0, level: "confirm", text: n(s?.pending) ? `${n(s?.pending)} ta dalil ko'rib chiqilmagan — ular ball olmaydi` : "Barcha dalillar ko'rib chiqilgan" },
    { key: "flags", ok: n(s?.flags) === 0, level: "block", text: n(s?.flags) ? `${n(s?.flags)} ta flag hal qilinmagan (taklif holatida)` : "Hal qilinmagan flaglar yo'q" },
    { key: "results", ok: n(s?.results) >= p.participants && p.participants > 0, level: "warn", text: `Hisoblangan natijalar: ${n(s?.results)} / ${p.participants}` },
  ];
}

/* ═════════════════ O'tishlar ═════════════════ */

export async function transitionPeriod(ctx: Actor, periodId: unknown, action: unknown, opts: { comment?: unknown; confirm?: boolean } = {}): Promise<{ status: KpiPeriodStatus }> {
  const id = uuid(periodId, "Davr", "periodId");
  const act = (Object.keys(PERIOD_ACTIONS) as PeriodAction[]).find((a) => a === action) ?? fail("Noma'lum amal");
  need(ctx, act === "close" ? "kpi.periods.close" : act === "reopen" ? "kpi.periods.reopen" : "kpi.periods.manage");
  const p = await getPeriodRow(id);
  if (!p) return notFound("Davr topilmadi");
  const def = PERIOD_ACTIONS[act];
  if (!def.from.includes(p.status)) return badTransition(`"${p.status}" holatidan "${def.label}" mumkin emas`);
  const comment = typeof opts.comment === "string" && opts.comment.trim() ? opts.comment.trim().slice(0, 500) : null;

  if (act === "open") {
    const { items, overloaded } = await openChecklist(p);
    const blocked = items.find((i) => i.level === "block" && !i.ok);
    if (blocked) return fail(blocked.text);
    if (overloaded.length && !opts.confirm) return fail("Yuklama anomaliyalarini ko'rib chiqqaningizni tasdiqlang");
    const parts = await listParticipants(id, "draft");
    await db.transaction(async (tx) => {
      const upd = await tx
        .update(kpiPeriods)
        .set({ status: "open", version: sql`${kpiPeriods.version} + 1` })
        .where(and(eq(kpiPeriods.id, id), eq(kpiPeriods.status, "draft")))
        .returning({ id: kpiPeriods.id });
      if (!upd.length) conflict("Davr holati o'zgargan — sahifani yangilang");
      await tx.delete(kpiParticipants).where(eq(kpiParticipants.periodId, id));
      if (parts.length) {
        await tx.insert(kpiParticipants).values(
          parts.map((x) => ({
            periodId: id,
            tutorId: x.tutorId,
            studentCount: x.studentCount,
            // 656 yuklama koeffitsienti (§5.5) — ma'lumot uchun; dvigatel o'zi hisoblaydi
            loadCoef: x.studentCount < x.normMin ? 0.95 : 1,
            included: true,
            reason: overloaded.some((o) => o.tutorId === x.tutorId) ? "Yuklama me'yordan ortiq — ochishda tasdiqlandi" : null,
          })),
        );
      }
    });
    await audit(ctx, "kpi.period.open", "kpi_period", id, { from: p.status, to: "open", participants: parts.length, overloadConfirmed: overloaded.length, comment });
    return { status: "open" };
  }

  if (act === "close") {
    const items = await closeChecklist(p);
    const blocked = items.find((i) => i.level === "block" && !i.ok);
    if (blocked) return fail(blocked.text);
    const pending = items.find((i) => i.key === "pending");
    if (pending && !pending.ok && !opts.confirm) return fail("Ko'rib chiqilmagan dalillar ball olmasligini tasdiqlang");
    await db.transaction(async (tx) => {
      await tx.update(kpiPeriods).set({ status: "closed", closedAt: new Date(), closedBy: ctx.userId, version: sql`${kpiPeriods.version} + 1` }).where(eq(kpiPeriods.id, id));
      await tx.execute(sql`update kpi_results set status = 'final', finalized_at = now(), finalized_by = ${ctx.userId} where period_id = ${id}`);
    });
    await audit(ctx, "kpi.period.close", "kpi_period", id, { from: p.status, to: "closed", comment });
    // K1: reyting snapshot (davr yopilganda qotiriladi; qayta ochib yopilsa — yangi seq)
    await import("../snapshots").then((m) => m.snapshotRating(id, ctx.userId, "close")).catch((e: unknown) => console.error(JSON.stringify({ level: "error", event: "kpi.rating_snapshot_failed", periodId: id, error: e instanceof Error ? e.message : "unknown" })));
    return { status: "closed" };
  }

  if (act === "reopen") {
    const reason = typeof opts.comment === "string" ? opts.comment.trim() : "";
    if (reason.length < 20) return fail("Sabab majburiy (kamida 20 belgi)", "comment");
    await db.transaction(async (tx) => {
      await tx.update(kpiPeriods).set({ status: "review", closedAt: null, closedBy: null, version: sql`${kpiPeriods.version} + 1` }).where(eq(kpiPeriods.id, id));
      await tx.execute(sql`update kpi_results set status = 'provisional', finalized_at = null, finalized_by = null where period_id = ${id}`);
    });
    await audit(ctx, "kpi.period.reopen", "kpi_period", id, { from: p.status, to: "review", reason: reason.slice(0, 500) });
    return { status: "review" };
  }

  await db.update(kpiPeriods).set({ status: def.to, version: sql`${kpiPeriods.version} + 1` }).where(eq(kpiPeriods.id, id));
  await audit(ctx, `kpi.period.${act}`, "kpi_period", id, { from: p.status, to: def.to, comment });
  return { status: def.to };
}

/** Holatga qarab foydalanuvchi bajara oladigan amallar. */
export function allowedActions(ctx: Actor, status: KpiPeriodStatus): PeriodAction[] {
  return (Object.keys(PERIOD_ACTIONS) as PeriodAction[]).filter((a) => {
    if (!PERIOD_ACTIONS[a].from.includes(status)) return false;
    if (a === "close") return hasPermission(ctx, "kpi.periods.close");
    if (a === "reopen") return hasPermission(ctx, "kpi.periods.reopen");
    return hasPermission(ctx, "kpi.periods.manage");
  });
}

export type PeriodEvent = { at: string; action: string; actor: string | null; from: string | null; to: string | null; note: string | null };

export async function periodJournal(periodId: string): Promise<PeriodEvent[]> {
  const rows = await db
    .select({ at: auditLog.at, action: auditLog.action, actor: auditLog.actorLabel, after: auditLog.after })
    .from(auditLog)
    .where(and(eq(auditLog.entity, "kpi_period"), eq(auditLog.entityId, periodId)))
    .orderBy(asc(auditLog.at));
  return rows.map((r) => {
    const a = (r.after ?? {}) as Record<string, unknown>;
    const note = (a.reason ?? a.comment ?? null) as string | null;
    return { at: r.at.toISOString(), action: r.action, actor: r.actor, from: (a.from as string) ?? null, to: (a.to as string) ?? null, note };
  });
}

/** Davr formasi uchun yillik davrlar. */
export async function yearPeriods(): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: kpiPeriods.id, name: kpiPeriods.name })
    .from(kpiPeriods)
    .where(and(isNull(kpiPeriods.deletedAt), eq(kpiPeriods.kind, "year"), inArray(kpiPeriods.status, ["draft", "open", "review", "closed"])))
    .orderBy(desc(kpiPeriods.startsOn));
}
