/**
 * K1 · KPI modifikator flaglari (NORMATIVE-SPEC §5, 501 §10–§12) — `/kpi/review/flags`.
 *
 *   proposed ─confirm (komissiya qarori №)─▶ confirmed ─revoke (sabab)─▶ revoked
 *       └────────────revoke (sabab)───────────────────────────────────┘
 *
 * - `false_data` (§10, ×0.90): oddiy rad etish jarima EMAS — faqat komissiya alohida qarori; dalil havolasi va asos majburiy;
 *   davrda bir marta (bir nechta holat — baribir 10%).
 * - `student_winner` (§11, +15): respublika/xalqaro g'olib (1–3-o'rin yoki rasmiy g'olib/sovrindor diplomi), hisobot davrida,
 *   g'oliblik sanasida talaba shu tyutorga biriktirilgan; diplom havolasi majburiy. +15 davrda bir marta (model `maxTimes`).
 * - `over_norm` (§12, ×1.10): faqat talabalar soni me'yordan qat'iy ko'p (`>` norm_max) VA komissiya tasdig'i bilan.
 *   Dvigatelga `flags.overNormConfirmed` uzatiladi — tasdiqsiz avtomatik qo'llanmaydi.
 * Taklif — `kpi.flags.propose` (scope), tasdiq/bekor — `kpi.flags.confirm` (rais). Taklif qilgan ≠ tasdiqlovchi.
 * Davr `closed/archived` → o'zgartirish yo'q (qayta ochish — superadmin, L-03). Har o'tish — audit; tasdiq/bekor → qayta hisob.
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { kpiParticipants, kpiPeriods } from "../../db/schema/kpi";
import { kpiFlags, type KpiFlagKind } from "../../db/schema/kpi-evidence";
import { departments, groups } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { students, tutorStudents } from "../../db/schema/students";
import { ConflictError, ForbiddenError, InvalidTransitionError, NotFoundError, PeriodClosedError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { parseInput } from "../http/validation";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission, scopeWhere, type Permission } from "../rbac";
import { buildMetrics } from "./metrics";
import { loadModelDef, resolveKpiSetup, type KpiPeriodDto } from "./model";

export const FLAG_UI_KINDS = ["false_data", "student_winner", "over_norm"] as const;
export type FlagUiKind = (typeof FLAG_UI_KINDS)[number];

export const FLAG_LABELS: Record<KpiFlagKind, { label: string; effect: string; basis: string }> = {
  false_data: { label: "Asossiz yoki soxta ma'lumot", effect: "−10% (×0,90)", basis: "501 §10" },
  student_winner: { label: "G'olib talaba (respublika/xalqaro)", effect: "+15 ball", basis: "501 §11" },
  over_norm: { label: "Me'yordan ortiq talaba", effect: "+10% (×1,10)", basis: "501 §12" },
  serious_offense: { label: "Jiddiy huquqbuzarlik", effect: "toifa — eng past", basis: "656" },
};

export const FLAG_STATUS_LABELS: Record<string, string> = { proposed: "Taklif", confirmed: "Tasdiqlangan", revoked: "Bekor qilingan" };
export const WINNER_LEVELS: Record<string, string> = { republic: "Respublika", international: "Xalqaro" };

const PERIOD_EDITABLE = new Set(["open", "review"]);

function readPerm(actor: Actor): Permission | null {
  if (hasPermission(actor, "kpi.flags.confirm")) return "kpi.flags.confirm";
  if (hasPermission(actor, "kpi.flags.propose")) return "kpi.flags.propose";
  return null;
}

/* ═════════════════════ Ko'rinish ═════════════════════ */

export type FlagDto = {
  id: string;
  version: number;
  tutorId: string;
  tutorName: string;
  facultyName: string | null;
  flag: KpiFlagKind;
  flagLabel: string;
  effect: string;
  status: "proposed" | "confirmed" | "revoked";
  statusLabel: string;
  note: string | null;
  decisionRef: string | null;
  evidenceUrl: string | null;
  details: { studentName?: string; groupName?: string | null; level?: string; event?: string; place?: string; wonOn?: string; studentCount?: number; normMax?: number };
  proposedByName: string | null;
  confirmedByName: string | null;
  confirmedAt: string | null;
  revokeReason: string | null;
  createdAt: string;
  updatedAt: string;
  mineProposed: boolean;
};

export type FlagTutorOption = { id: string; name: string; facultyName: string | null; studentCount: number | null };

export type FlagsPageDto =
  | { state: "forbidden" }
  | { state: "not_configured"; reason: "no_period" | "no_model"; message: string; periods: KpiPeriodDto[]; period: KpiPeriodDto | null }
  | {
      state: "ok";
      period: KpiPeriodDto;
      periods: KpiPeriodDto[];
      flags: FlagDto[];
      /** Filtrsiz ro'yxat (drawer: filtrdan tashqari flag ham ochiladi, masalan tasdiqlangandan keyin). */
      all: FlagDto[];
      counts: { proposed: number; confirmed: number; revoked: number };
      tutors: FlagTutorOption[];
      /** Model 501 `over_norm` modifikatori bormi va me'yor (`> normMax`). */
      overNorm: { enabled: boolean; normMax: number | null; candidates: FlagTutorOption[] };
      /** Modelda `student_winner` / `false_data` modifikatori bormi (yo'q bo'lsa flag natijaga ta'sir qilmaydi — UI aytadi). */
      modifiers: Record<FlagUiKind, boolean>;
      canPropose: boolean;
      canConfirm: boolean;
      editable: boolean;
    };

async function tutorOptions(actor: Actor, period: KpiPeriodDto, perm: Permission): Promise<FlagTutorOption[]> {
  const scope = scopeWhere(actor, perm, { facultyId: tutors.facultyId, tutorId: tutors.id });
  const frozen = await db
    .select({ id: tutors.id, name: employees.fullName, facultyName: sql<string | null>`${departments.name}->>'uz'`, studentCount: kpiParticipants.studentCount })
    .from(kpiParticipants)
    .innerJoin(tutors, eq(tutors.id, kpiParticipants.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(eq(kpiParticipants.periodId, period.id), eq(kpiParticipants.included, true), scope))
    .orderBy(asc(employees.fullName));
  if (frozen.length) return frozen;
  const live = await db
    .select({ id: tutors.id, name: employees.fullName, facultyName: sql<string | null>`${departments.name}->>'uz'` })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(eq(tutors.active, true), eq(tutors.kpiParticipant, true), scope))
    .orderBy(asc(employees.fullName));
  const m = await buildMetrics(
    live.map((t) => t.id),
    period.startsOn,
    period.endsOn,
  );
  return live.map((t) => ({ ...t, studentCount: m.get(t.id)?.studentCount ?? null }));
}

async function modelInfo(period: KpiPeriodDto): Promise<{ normMax: number | null; modifiers: Record<FlagUiKind, boolean> }> {
  const model = period.aVersionId ? await loadModelDef(period.aVersionId) : null;
  const mods = model?.modifiers ?? [];
  const on = mods.find((m) => m.code === "over_norm" && m.condition.type === "student_count_above");
  return {
    normMax: on && on.condition.type === "student_count_above" ? on.condition.value : null,
    modifiers: {
      over_norm: !!on,
      student_winner: mods.some((m) => m.code === "student_winner"),
      false_data: mods.some((m) => m.code === "false_data"),
    },
  };
}

export async function listFlags(actor: Actor, opts: { periodId?: string | null; status?: string | null; kind?: string | null; q?: string | null }): Promise<FlagsPageDto> {
  const perm = readPerm(actor);
  if (!perm) return { state: "forbidden" };
  const setup = await resolveKpiSetup(opts.periodId);
  if (!setup.ok) return { state: "not_configured", reason: setup.reason, message: setup.message, periods: setup.periods, period: setup.period };
  const { period, periods } = setup;
  const scope = scopeWhere(actor, perm, { facultyId: tutors.facultyId, tutorId: tutors.id });
  const proposer = sql<string | null>`(select u.name from users u where u.id = ${kpiFlags.proposedBy})`;
  const confirmer = sql<string | null>`(select u.name from users u where u.id = ${kpiFlags.confirmedBy})`;
  const rows = await db
    .select({ f: kpiFlags, tutorName: employees.fullName, facultyName: sql<string | null>`${departments.name}->>'uz'`, proposer, confirmer })
    .from(kpiFlags)
    .innerJoin(tutors, eq(tutors.id, kpiFlags.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(eq(kpiFlags.periodId, period.id), isNull(kpiFlags.deletedAt), scope))
    .orderBy(desc(kpiFlags.updatedAt));
  const all = rows.map(({ f, tutorName, facultyName, proposer: pn, confirmer: cn }): FlagDto => {
    const kind = f.flag as KpiFlagKind;
    return {
      id: f.id,
      version: f.version,
      tutorId: f.tutorId,
      tutorName,
      facultyName,
      flag: kind,
      flagLabel: FLAG_LABELS[kind]?.label ?? kind,
      effect: FLAG_LABELS[kind]?.effect ?? "",
      status: f.status as FlagDto["status"],
      statusLabel: FLAG_STATUS_LABELS[f.status] ?? f.status,
      note: f.note,
      decisionRef: f.decisionRef,
      evidenceUrl: f.evidenceUrl,
      details: (f.details ?? {}) as FlagDto["details"],
      proposedByName: pn,
      confirmedByName: cn,
      confirmedAt: f.confirmedAt ? f.confirmedAt.toISOString() : null,
      revokeReason: f.revokeReason,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
      mineProposed: f.proposedBy === actor.userId,
    };
  });
  const q = opts.q?.trim().toLowerCase();
  const flags = all.filter(
    (f) => (!opts.status || f.status === opts.status) && (!opts.kind || f.flag === opts.kind) && (!q || f.tutorName.toLowerCase().includes(q) || (f.details.studentName ?? "").toLowerCase().includes(q)),
  );
  const [tutorList, info] = await Promise.all([tutorOptions(actor, period, perm), modelInfo(period)]);
  const candidates = info.normMax === null ? [] : tutorList.filter((t) => (t.studentCount ?? 0) > info.normMax!);
  return {
    state: "ok",
    period,
    periods,
    flags,
    all,
    counts: {
      proposed: all.filter((f) => f.status === "proposed").length,
      confirmed: all.filter((f) => f.status === "confirmed").length,
      revoked: all.filter((f) => f.status === "revoked").length,
    },
    tutors: tutorList,
    overNorm: { enabled: info.modifiers.over_norm, normMax: info.normMax, candidates },
    modifiers: info.modifiers,
    canPropose: hasPermission(actor, "kpi.flags.propose"),
    canConfirm: hasPermission(actor, "kpi.flags.confirm"),
    editable: PERIOD_EDITABLE.has(period.status),
  };
}

/** Tanlangan tyutorga davrda biriktirilgan talabalar (student_winner formasi uchun). */
export async function tutorStudentsForFlag(actor: Actor, periodId: string, tutorId: string): Promise<{ id: string; name: string; groupName: string | null }[]> {
  const perm = readPerm(actor);
  if (!perm) throw new ForbiddenError();
  const pid = assertUuid(periodId);
  const tid = assertUuid(tutorId);
  const [p] = await db.select({ startsOn: kpiPeriods.startsOn, endsOn: kpiPeriods.endsOn }).from(kpiPeriods).where(eq(kpiPeriods.id, pid)).limit(1);
  if (!p) throw new NotFoundError();
  const [t] = await db.select({ id: tutors.id }).from(tutors).where(and(eq(tutors.id, tid), scopeWhere(actor, perm, { facultyId: tutors.facultyId, tutorId: tutors.id }))).limit(1);
  if (!t) throw new NotFoundError();
  const rows = await db
    .selectDistinct({ id: students.id, name: students.fullName, groupName: groups.name })
    .from(tutorStudents)
    .innerJoin(students, eq(students.id, tutorStudents.studentId))
    .leftJoin(groups, eq(groups.id, students.groupId))
    .where(and(eq(tutorStudents.tutorId, tid), sql`${tutorStudents.validFrom} <= ${p.endsOn}::date`, sql`(${tutorStudents.validTo} is null or ${tutorStudents.validTo} >= ${p.startsOn}::date)`))
    .orderBy(asc(students.fullName));
  return rows.map((r) => ({ id: r.id, name: r.name, groupName: r.groupName }));
}

/* ═════════════════════ Taklif ═════════════════════ */

const zUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => /^https?:\/\/[^\s]+$/i.test(v), "Faqat http/https havola");

export const ProposeFlagInput = z.discriminatedUnion("flag", [
  z.object({
    flag: z.literal("false_data"),
    periodId: z.string().uuid(),
    tutorId: z.string().uuid(),
    evidenceUrl: zUrl,
    note: z.string().trim().min(20, "Asosni batafsil yozing (kamida 20 belgi)").max(4000),
  }),
  z.object({
    flag: z.literal("student_winner"),
    periodId: z.string().uuid(),
    tutorId: z.string().uuid(),
    studentId: z.string().uuid(),
    level: z.enum(["republic", "international"]),
    event: z.string().trim().min(3, "Tanlov/olimpiada nomi").max(300),
    place: z.string().trim().min(1).max(60),
    wonOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana YYYY-MM-DD"),
    evidenceUrl: zUrl,
    note: z.string().trim().max(4000).optional().nullable(),
  }),
  z.object({
    flag: z.literal("over_norm"),
    periodId: z.string().uuid(),
    tutorId: z.string().uuid(),
    evidenceUrl: zUrl.optional().nullable(),
    note: z.string().trim().max(4000).optional().nullable(),
  }),
]);
export type ProposeFlagInput = z.infer<typeof ProposeFlagInput>;

async function periodRow(id: string) {
  const [p] = await db.select().from(kpiPeriods).where(and(eq(kpiPeriods.id, id), isNull(kpiPeriods.deletedAt))).limit(1);
  if (!p) throw new NotFoundError();
  return p;
}

async function tutorInScope(actor: Actor, perm: Permission, tutorId: string) {
  const [t] = await db
    .select({ id: tutors.id, facultyId: tutors.facultyId, userId: tutors.userId })
    .from(tutors)
    .where(and(eq(tutors.id, tutorId), scopeWhere(actor, perm, { facultyId: tutors.facultyId, tutorId: tutors.id })))
    .limit(1);
  if (!t) throw new NotFoundError();
  return t;
}

const PLACE_OK = /^(1|2|3|i|ii|iii|g'olib|g‘olib|golib|sovrindor|gran-?pri)\b/i;

export async function proposeFlag(actor: Actor, raw: ProposeFlagInput, meta: RequestMeta = {}): Promise<{ id: string }> {
  requirePermission(actor, "kpi.flags.propose");
  const input = parseInput(ProposeFlagInput, raw);
  const p = await periodRow(input.periodId);
  if (!PERIOD_EDITABLE.has(p.status)) throw new PeriodClosedError(p.status === "draft" ? "Davr hali ochilmagan" : undefined);
  const t = await tutorInScope(actor, "kpi.flags.propose", input.tutorId);
  if (t.userId && t.userId === actor.userId) throw new ForbiddenError("O'zingizga flag taklif qila olmaysiz");
  const active = await db
    .select({ id: kpiFlags.id, details: kpiFlags.details })
    .from(kpiFlags)
    .where(and(eq(kpiFlags.periodId, p.id), eq(kpiFlags.tutorId, t.id), eq(kpiFlags.flag, input.flag), inArray(kpiFlags.status, ["proposed", "confirmed"]), isNull(kpiFlags.deletedAt)));
  let details: Record<string, unknown> = {};
  let note = input.note ?? null;

  if (input.flag === "false_data") {
    if (active.length) throw new ConflictError("Bu davrda tyutorga “asossiz/soxta ma'lumot” flagi allaqachon bor (davrda bir marta, §5.2)");
  } else if (input.flag === "over_norm") {
    if (active.length) throw new ConflictError("Bu davrda “me'yordan ortiq” flagi allaqachon bor");
    const info = await modelInfo({ ...p, submitDeadline: null, closedAt: null } as unknown as KpiPeriodDto);
    if (!info.modifiers.over_norm || info.normMax === null) throw new ValidationError("Davr modelida “me'yordan ortiq” (over_norm) modifikatori yo'q", { flag: "Model qo'llamaydi" });
    const [part] = await db
      .select({ studentCount: kpiParticipants.studentCount })
      .from(kpiParticipants)
      .where(and(eq(kpiParticipants.periodId, p.id), eq(kpiParticipants.tutorId, t.id)))
      .limit(1);
    const count = part?.studentCount ?? (await buildMetrics([t.id], p.startsOn, p.endsOn)).get(t.id)?.studentCount ?? 0;
    if (!(count > info.normMax)) throw new ValidationError(`Talabalar soni ${count} — me'yor ${info.normMax} dan ortiq emas (shart: > ${info.normMax})`, { tutorId: "Shart bajarilmagan" });
    details = { studentCount: count, normMax: info.normMax };
  } else {
    if (input.wonOn < p.startsOn || input.wonOn > p.endsOn) throw new ValidationError("Ma'lumotlar noto'g'ri", { wonOn: `G'oliblik sanasi hisobot davrida bo'lishi kerak: ${p.startsOn} – ${p.endsOn}` });
    if (!PLACE_OK.test(input.place.trim())) throw new ValidationError("Ma'lumotlar noto'g'ri", { place: "Faqat g'oliblik: 1–3-o'rin yoki “g'olib/sovrindor” (ishtirok hisobga olinmaydi)" });
    const [link] = await db
      .select({ name: students.fullName, groupName: groups.name })
      .from(tutorStudents)
      .innerJoin(students, eq(students.id, tutorStudents.studentId))
      .leftJoin(groups, eq(groups.id, students.groupId))
      .where(
        and(
          eq(tutorStudents.tutorId, t.id),
          eq(tutorStudents.studentId, input.studentId),
          sql`${tutorStudents.validFrom} <= ${input.wonOn}::date`,
          sql`(${tutorStudents.validTo} is null or ${tutorStudents.validTo} >= ${input.wonOn}::date)`,
        ),
      )
      .limit(1);
    if (!link) throw new ValidationError("Ma'lumotlar noto'g'ri", { studentId: "G'oliblik sanasida talaba bu tyutorga biriktirilmagan (§5.3 b)" });
    const dup = active.find((a) => (a.details as { studentId?: string; event?: string } | null)?.studentId === input.studentId && (a.details as { event?: string }).event?.toLowerCase() === input.event.toLowerCase());
    if (dup) throw new ConflictError("Bu talaba va tanlov bo'yicha flag allaqachon bor");
    details = { studentId: input.studentId, studentName: link.name, groupName: link.groupName, level: input.level, event: input.event, place: input.place, wonOn: input.wonOn };
    note = note || null;
  }

  const [row] = await db
    .insert(kpiFlags)
    .values({ periodId: p.id, tutorId: t.id, flag: input.flag, value: 1, status: "proposed", proposedBy: actor.userId, note, evidenceUrl: input.evidenceUrl ?? null, details })
    .returning({ id: kpiFlags.id });
  await audit(actor, { action: "kpi.flag.propose", entity: "kpi_flag", entityId: row.id, facultyId: t.facultyId, after: { flag: input.flag, tutorId: t.id, periodId: p.id, evidenceUrl: input.evidenceUrl ?? null } }, meta);
  return row;
}

/* ═════════════════════ Tasdiq / bekor ═════════════════════ */

export const FlagDecisionInput = z.object({
  action: z.enum(["confirm", "revoke"]),
  version: z.coerce.number().int(),
  decisionRef: z.string().trim().max(200).optional().nullable(),
  reason: z.string().trim().max(2000).optional().nullable(),
});
export type FlagDecisionInput = z.infer<typeof FlagDecisionInput>;

export async function decideFlag(actor: Actor, id: string, raw: FlagDecisionInput, meta: RequestMeta = {}): Promise<{ status: string; recalc: boolean }> {
  const fid = assertUuid(id);
  const input = parseInput(FlagDecisionInput, raw);
  const [f] = await db.select().from(kpiFlags).where(and(eq(kpiFlags.id, fid), isNull(kpiFlags.deletedAt))).limit(1);
  if (!f) throw new NotFoundError();
  const perm = readPerm(actor);
  if (!perm) throw new NotFoundError();
  const t = await tutorInScope(actor, perm, f.tutorId);
  const p = await periodRow(f.periodId);
  if (!PERIOD_EDITABLE.has(p.status)) throw new PeriodClosedError("Davr yopilgan — flagni o'zgartirish uchun davrni qayta ochish kerak (superadmin)");
  assertVersion(input.version, f);
  const now = new Date();
  let set: Partial<typeof kpiFlags.$inferInsert>;
  if (input.action === "confirm") {
    requirePermission(actor, "kpi.flags.confirm");
    if (f.status !== "proposed") throw new InvalidTransitionError(f.status, "confirm", f.status === "confirmed" ? ["revoke"] : []);
    if (f.proposedBy === actor.userId) throw new ForbiddenError("Taklif qilgan a'zo o'zi tasdiqlay olmaydi (ikki kishi qoidasi)");
    if (t.userId && t.userId === actor.userId) throw new ForbiddenError("O'zingizga oid flagni tasdiqlay olmaysiz");
    const ref = (input.decisionRef ?? "").trim();
    if (ref.length < 3) throw new ValidationError("Ma'lumotlar noto'g'ri", { decisionRef: "Ishchi komissiya qarori raqami va sanasi majburiy" });
    if (f.flag === "false_data" && !f.evidenceUrl) throw new ValidationError("Dalil havolasi yo'q — tasdiqlab bo'lmaydi", { evidenceUrl: "Majburiy" });
    set = { status: "confirmed", confirmedBy: actor.userId, confirmedAt: now, decisionRef: ref };
  } else {
    if (f.status === "revoked") throw new InvalidTransitionError(f.status, "revoke", []);
    const ownProposal = f.status === "proposed" && f.proposedBy === actor.userId;
    if (!ownProposal) requirePermission(actor, "kpi.flags.confirm");
    const reason = (input.reason ?? "").trim();
    if (reason.length < 10) throw new ValidationError("Ma'lumotlar noto'g'ri", { reason: "Bekor qilish sababi majburiy (kamida 10 belgi)" });
    set = { status: "revoked", revokedBy: actor.userId, revokeReason: reason };
  }
  const upd = await db
    .update(kpiFlags)
    .set({ ...set, version: f.version + 1, updatedAt: now })
    .where(and(eq(kpiFlags.id, f.id), eq(kpiFlags.version, f.version)))
    .returning({ id: kpiFlags.id });
  if (!upd.length) throw new ConflictError();
  await audit(
    actor,
    { action: `kpi.flag.${input.action}`, entity: "kpi_flag", entityId: f.id, facultyId: t.facultyId, before: { status: f.status }, after: { status: set.status, flag: f.flag, decisionRef: set.decisionRef ?? null, reason: set.revokeReason ?? null } },
    meta,
  );
  const recalc = input.action === "confirm" || f.status === "confirmed";
  if (recalc) {
    const { recalcTutors } = await import("./results");
    await recalcTutors(f.periodId, [f.tutorId]).catch(() => undefined);
  }
  return { status: set.status!, recalc };
}
