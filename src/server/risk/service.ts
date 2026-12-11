/**
 * D-125 · Xavf modeli: sozlama (`app_settings['risk.rules'].rules` — mavjud D-51 kalitining ustiga, `zones` saqlanadi),
 * hisob (tungi sinxrondan keyin, FAQAT lokal baza — HEMIS so'rovisiz) va natija `student_risk_scores` (+ `factors`).
 *
 *  - Davomat: har hisobda `student_absence_snapshots` ga joriy semestr sababsiz soati yoziladi; 30 kunlik farq shu tarixdan.
 *    Tarix hali yo'q → semestr o'rtachasi 30 kunga (taxmin, izohda ochiq yoziladi).
 *  - Qizilga O'TISH (oldingi hisobda qizil bo'lmagan) → tyutorga `student.risk_red` (tyutor bo'yicha bitta, kuniga bir marta).
 *    Birinchi hisobda (oldingi holat yo'q) bildirishnoma yuborilmaydi — boshlang'ich holat.
 *  - Avtomatik zona (`autoZone`, standart O'CHIQ): qo'lda belgilanmagan talabalar `student_zones` qatori `set_by = NULL`
 *    bilan yoziladi; qo'lda belgi (`set_by` = foydalanuvchi) USTUN va tegilmaydi. O'chirilsa avtomatik qatorlar o'chiriladi.
 */
import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { studentRiskScores } from "../../db/schema/monitoring";
import { appSettings } from "../../db/schema/settings";
import { ValidationError } from "../http/errors";
import { audit, tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission } from "../rbac";
import { academicYears } from "../monitoring/academic";
import { computeRisk, resolveRiskModel, RiskModelSchema, unexcusedLast30, type RiskInput, type RiskLevel, type RiskModel } from "./model";

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];
const KEY = "risk.rules";
const RUN_KEY = "risk.last_run";

export function canManageRisk(actor: Actor): boolean {
  return hasPermission(actor, "settings.manage");
}

async function readKey(key: string): Promise<Record<string, unknown> | null> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return r?.value && typeof r.value === "object" ? (r.value as Record<string, unknown>) : null;
}

export async function getRiskModel(): Promise<RiskModel> {
  const v = await readKey(KEY).catch(() => null);
  return resolveRiskModel(v?.rules);
}

export async function saveRiskModel(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<RiskModel> {
  requirePermission(actor, "settings.manage");
  const p = RiskModelSchema.safeParse(input);
  if (!p.success) {
    const fields: Record<string, string> = {};
    for (const i of p.error.issues) fields[i.path.join(".") || "model"] = i.message;
    throw new ValidationError("Xavf modeli noto'g'ri", fields);
  }
  const cur = (await readKey(KEY)) ?? {};
  const before = resolveRiskModel(cur.rules);
  const value = { ...cur, rules: p.data };
  await db.insert(appSettings).values({ key: KEY, value, updatedBy: actor.userId }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.userId, updatedAt: new Date() } });
  await audit(actor, { action: "risk.model.update", entity: "app_settings", entityId: null, before: before as unknown as Record<string, unknown>, after: p.data as unknown as Record<string, unknown> }, meta);
  // Avtomatik zona o'chirilsa — avtomatik qatorlar darhol olib tashlanadi (qo'lda belgilar qoladi).
  if (before.autoZone && !p.data.autoZone) await db.execute(sql`delete from student_zones where set_by is null`);
  return p.data;
}

export type RiskRunInfo = { at: string; durationMs: number; students: number; high: number; medium: number; stable: number; critical: number; newlyRed: number; notified: number; autoZone: { applied: number; removed: number } | null; trigger: string };

export async function lastRiskRun(): Promise<RiskRunInfo | null> {
  const v = await readKey(RUN_KEY).catch(() => null);
  return v && typeof v.at === "string" ? (v as unknown as RiskRunInfo) : null;
}

const g = globalThis as unknown as { __riskRun?: Promise<RiskRunInfo> | null };

/** Bir vaqtda bitta hisob (parallel chaqiruv — o'sha natijani kutadi). */
export function runRiskScoring(o: { trigger?: string; now?: Date; notify?: boolean } = {}): Promise<RiskRunInfo> {
  if (g.__riskRun) return g.__riskRun;
  const p = computeAll(o).finally(() => {
    g.__riskRun = null;
  });
  g.__riskRun = p;
  return p;
}

/** Talaba zonasi → D-120 hudud kodi (`h_student_living_status`: Yashil/Sariq/Qizil). */
async function zoneCodes(): Promise<Record<RiskLevel, string>> {
  const rows = rowsOf(await db.execute(sql`select code, name->>'uz' nm from classifiers where classifier = 'h_student_living_status'`));
  const find = (re: RegExp, fb: string) => String(rows.find((r) => re.test(String(r.nm ?? "")))?.code ?? fb);
  return { stable: find(/yashil/i, "11"), medium: find(/sariq/i, "12"), high: find(/qizil/i, "13") };
}

function semesterStart(today: string): string {
  const [y, m] = today.split("-").map(Number);
  // Kuzgi semestr: 1-sentabr (yanvar ham shu semestr); bahorgi — 1-fevral (taxmin, faqat tarix yo'q bo'lganda ishlatiladi).
  if (m >= 9) return `${y}-09-01`;
  if (m === 1) return `${y - 1}-09-01`;
  return `${y}-02-01`;
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const minusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

async function computeAll(o: { trigger?: string; now?: Date; notify?: boolean }): Promise<RiskRunInfo> {
  const t0 = Date.now();
  const now = o.now ?? new Date();
  const today = tashkentDate(now);
  const model = await getRiskModel();

  // 1) Faol talabalar (ERP yashash turi ustun) va faol tyutor biriktirishi.
  const stu = rowsOf(
    await db.execute(sql`select s.id, s.full_name, s.semester_code, coalesce(sl.accommodation_code, s.accommodation_code) acc, (sl.accommodation_code is not null) acc_erp,
        (select ts.tutor_id from tutor_students ts where ts.student_id = s.id and ts.valid_to is null limit 1) tutor_id
      from students s left join student_living sl on sl.student_id = s.id where s.hemis_active`),
  );

  // 2) Davomat: joriy semestr kumulyativ sababsiz soat + snapshot.
  const absRows = rowsOf(
    await db.execute(sql`select distinct on (a.student_id) a.student_id, a.education_year, a.semester, a.absent_unexcused from student_absence a
      where a.student_id is not null order by a.student_id, a.education_year desc, a.semester desc`),
  );
  const absSem = rowsOf(await db.execute(sql`select distinct education_year y, semester s from student_absence where education_year = (select max(education_year) from student_absence)`));
  const synced = new Map(absSem.map((r) => [String(r.s), String(r.y)]));
  const absBy = new Map(absRows.map((r) => [String(r.student_id), { period: `${r.education_year}:${r.semester}`, unexcused: Number(r.absent_unexcused ?? 0) }]));
  const current = new Map<string, { period: string; unexcused: number }>();
  for (const s of stu) {
    const id = String(s.id);
    const a = absBy.get(id);
    const sem = s.semester_code == null ? null : String(s.semester_code);
    if (a && (!sem || a.period.endsWith(`:${sem}`))) current.set(id, a);
    else if (sem && synced.has(sem)) current.set(id, { period: `${synced.get(sem)}:${sem}`, unexcused: 0 });
  }
  const snapVals = [...current.entries()];
  for (let i = 0; i < snapVals.length; i += 1000) {
    const chunk = snapVals.slice(i, i + 1000);
    await db.execute(sql`insert into student_absence_snapshots (student_id, day, period, unexcused) values ${sql.join(
      chunk.map(([id, c]) => sql`(${id}::uuid, ${today}::date, ${c.period}, ${c.unexcused})`),
      sql`, `,
    )} on conflict (student_id, day) do update set period = excluded.period, unexcused = excluded.unexcused`);
  }
  await db.execute(sql`delete from student_absence_snapshots where day < ${minusDays(today, 120)}::date`);
  const d30 = minusDays(today, 30);
  const at30 = rowsOf(await db.execute(sql`select distinct on (student_id) student_id, day::text as d, period, unexcused from student_absence_snapshots where day <= ${d30}::date order by student_id, day desc`));
  const oldest = rowsOf(await db.execute(sql`select distinct on (student_id) student_id, day::text as d, period, unexcused from student_absence_snapshots where day > ${d30}::date and day < ${today}::date order by student_id, day asc`));
  const olderBy = new Map<string, { day: string; period: string; unexcused: number }[]>();
  for (const r of [...at30, ...oldest]) {
    const id = String(r.student_id);
    olderBy.set(id, [...(olderBy.get(id) ?? []), { day: String(r.d).slice(0, 10), period: String(r.period), unexcused: Number(r.unexcused) }]);
  }
  const semDays = daysBetween(semesterStart(today), today) + 1;

  // 3) Akademik: qarzdor fanlar (oxirgi yopilgan yil), GPA (oxirgi ikki yil).
  const { closedYear } = await academicYears();
  const acad = rowsOf(await db.execute(sql`select student_id, education_year, gpa, debt_subjects from student_academic where student_id is not null`));
  const debts = new Map<string, number>();
  const gpas = new Map<string, { y: string; g: number }[]>();
  for (const r of acad) {
    const id = String(r.student_id);
    if (closedYear && String(r.education_year) === closedYear && r.debt_subjects != null) debts.set(id, Number(r.debt_subjects));
    if (r.gpa != null && Number(r.gpa) > 0) gpas.set(id, [...(gpas.get(id) ?? []), { y: String(r.education_year), g: Number(r.gpa) }]);
  }

  // 4) Kontrakt: eng so'nggi o'quv yili.
  const ct = rowsOf(
    await db.execute(sql`select student_id, sum(amount)::float amount, sum(coalesce(paid, 0))::float paid from student_contracts
      where student_id is not null and education_year = (select max(education_year) from student_contracts) group by 1`),
  );
  const contracts = new Map(ct.map((r) => [String(r.student_id), { amount: Number(r.amount ?? 0), paid: Number(r.paid ?? 0) }]));

  // 5) Tashrif normasi: joriy chorak (D-120 hisobi; qabul qilinganlar) + rad etilganlar.
  const visitsBy = new Map<string, { rejected: number; norm: number; counted: number; elapsed: number }>();
  try {
    const { currentQuarter, studentNormRows } = await import("../visits/norms");
    const cq = await currentQuarter(today);
    if (cq && cq.endsOn >= today) {
      const tutorIds = [...new Set(stu.map((s) => s.tutor_id).filter(Boolean).map(String))];
      const elapsed = Math.max(0, Math.min(1, (daysBetween(cq.startsOn, today) + 1) / (daysBetween(cq.startsOn, cq.endsOn) + 1)));
      const { rows } = await studentNormRows(tutorIds, [cq]);
      const rej = rowsOf(
        await db.execute(sql`select student_id, tutor_id, count(*)::int n from visits where deleted_at is null and review_status = 'rejected'
          and visited_at >= (${cq.startsOn}::date)::timestamp - interval '5 hours' and visited_at < (${cq.endsOn}::date + 1)::timestamp - interval '5 hours' group by 1, 2`),
      );
      const rejBy = new Map(rej.map((r) => [`${r.tutor_id}:${r.student_id}`, Number(r.n)]));
      const activeTutor = new Map(stu.map((s) => [String(s.id), s.tutor_id ? String(s.tutor_id) : null]));
      for (const r of rows) {
        if (activeTutor.get(r.studentId) !== r.tutorId) continue;
        const rejected = r.counted >= r.norm ? 0 : (rejBy.get(`${r.tutorId}:${r.studentId}`) ?? 0);
        visitsBy.set(r.studentId, { rejected, norm: r.norm, counted: r.counted, elapsed });
      }
    }
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "risk.visits_failed", code: e instanceof Error ? e.name : "error" }));
  }

  // 6) Hisob.
  const prev = new Map(rowsOf(await db.execute(sql`select student_id, level from student_risk_scores`)).map((r) => [String(r.student_id), String(r.level)]));
  const out: { id: string; tutorId: string | null; name: string; score: number; level: RiskLevel; critical: boolean; reasons: string[]; factors: Record<string, unknown>[] }[] = [];
  for (const s of stu) {
    const id = String(s.id);
    const yrs = (gpas.get(id) ?? []).sort((a, b) => (a.y < b.y ? 1 : -1));
    const att = unexcusedLast30(current.get(id) ?? null, olderBy.get(id) ?? [], today, semDays);
    const input: RiskInput = {
      unexcused30: att.value,
      attendanceBasis: att.basis,
      attendanceDays: att.days,
      debtSubjects: debts.has(id) ? debts.get(id)! : null,
      gpaLast: yrs[0]?.g ?? null,
      gpaPrev: yrs[1]?.g ?? null,
      contract: contracts.get(id) ?? null,
      accommodationCode: s.acc == null ? null : String(s.acc),
      accommodationFromErp: s.acc_erp === true,
      visits: visitsBy.get(id) ?? null,
    };
    const r = computeRisk(input, model);
    out.push({ id, tutorId: s.tutor_id ? String(s.tutor_id) : null, name: String(s.full_name), score: r.score, level: r.level, critical: r.critical, reasons: r.reasons.slice(0, 6), factors: r.factors as unknown as Record<string, unknown>[] });
  }
  const at = new Date();
  for (let i = 0; i < out.length; i += 500) {
    const chunk = out.slice(i, i + 500);
    await db
      .insert(studentRiskScores)
      .values(chunk.map((x) => ({ studentId: x.id, score: x.score, level: x.level, critical: x.critical, reasons: x.reasons, factors: x.factors, computedAt: at })))
      .onConflictDoUpdate({
        target: studentRiskScores.studentId,
        set: { score: sql`excluded.score`, level: sql`excluded.level`, critical: sql`excluded.critical`, reasons: sql`excluded.reasons`, factors: sql`excluded.factors`, computedAt: sql`excluded.computed_at` },
      });
  }
  await db.execute(sql`delete from student_risk_scores r where not exists (select 1 from students s where s.id = r.student_id and s.hemis_active)`);

  // 7) Qizilga o'tganlar → tyutorga bildirishnoma (tyutor bo'yicha bitta).
  const newlyRed = out.filter((x) => x.level === "high" && prev.has(x.id) && prev.get(x.id) !== "high");
  let notified = 0;
  if (model.notifyRed && o.notify !== false && newlyRed.length) {
    const byTutor = new Map<string, typeof newlyRed>();
    for (const x of newlyRed) if (x.tutorId) byTutor.set(x.tutorId, [...(byTutor.get(x.tutorId) ?? []), x]);
    if (byTutor.size) {
      const users = rowsOf(
        await db.execute(sql`select id, user_id from tutors where user_id is not null and id in (${sql.join(
          [...byTutor.keys()].map((x) => sql`${x}::uuid`),
          sql`, `,
        )})`),
      );
      const { notify } = await import("../notify/notify");
      for (const u of users) {
        const list = (byTutor.get(String(u.id)) ?? []).sort((a, b) => b.score - a.score);
        const r = await notify(String(u.user_id), "student.risk_red", { count: list.length, names: list.slice(0, 5).map((x) => x.name), day: today, dedupeKey: `risk_red:${u.id}:${today}` }, { now });
        if (r.inApp) notified++;
      }
    }
  }

  // 8) Avtomatik zona (standart o'chiq).
  let autoZone: RiskRunInfo["autoZone"] = null;
  if (model.autoZone) {
    const codes = await zoneCodes();
    let applied = 0;
    for (let i = 0; i < out.length; i += 1000) {
      const chunk = out.slice(i, i + 1000);
      const res = await db.execute(sql`insert into student_zones (student_id, living_status_code, set_by) values ${sql.join(
        chunk.map((x) => sql`(${x.id}::uuid, ${codes[x.level]}, null)`),
        sql`, `,
      )} on conflict (student_id) do update set living_status_code = excluded.living_status_code, updated_at = now()
        where student_zones.set_by is null and student_zones.living_status_code is distinct from excluded.living_status_code`);
      applied += Number((res as { affectedRows?: number; rowCount?: number }).affectedRows ?? (res as { rowCount?: number }).rowCount ?? 0);
    }
    autoZone = { applied, removed: 0 };
  } else {
    const res = await db.execute(sql`delete from student_zones where set_by is null`);
    const removed = Number((res as { affectedRows?: number; rowCount?: number }).affectedRows ?? (res as { rowCount?: number }).rowCount ?? 0);
    if (removed) autoZone = { applied: 0, removed };
  }

  const info: RiskRunInfo = {
    at: at.toISOString(),
    durationMs: Date.now() - t0,
    students: out.length,
    high: out.filter((x) => x.level === "high").length,
    medium: out.filter((x) => x.level === "medium").length,
    stable: out.filter((x) => x.level === "stable").length,
    critical: out.filter((x) => x.critical).length,
    newlyRed: newlyRed.length,
    notified,
    autoZone,
    trigger: o.trigger ?? "manual",
  };
  await db.insert(appSettings).values({ key: RUN_KEY, value: info }).onConflictDoUpdate({ target: appSettings.key, set: { value: info, updatedAt: new Date() } });
  console.info(JSON.stringify({ level: "info", event: "risk.scored", ...info }));
  return info;
}

/** Admin: "Hozir qayta hisoblash" (audit). */
export async function recomputeRiskNow(actor: Actor, meta: RequestMeta = {}): Promise<RiskRunInfo> {
  requirePermission(actor, "settings.manage");
  const info = await runRiskScoring({ trigger: "manual" });
  await audit(actor, { action: "risk.recompute", entity: "student_risk_scores", entityId: null, after: { students: info.students, high: info.high, medium: info.medium } }, meta);
  return info;
}

/* ───────────────────────── O'qish (UI) ───────────────────────── */

export type StudentRiskView = { score: number; level: RiskLevel; critical: boolean; factors: { key: string; share: number; points: number; weight: number; value: number | null; note: string }[]; computedAt: string } | null;

export async function studentRisk(studentId: string): Promise<StudentRiskView> {
  const [r] = await db.select().from(studentRiskScores).where(eq(studentRiskScores.studentId, studentId)).limit(1);
  if (!r) return null;
  return { score: r.score, level: r.level as RiskLevel, critical: r.critical, factors: (r.factors ?? []) as NonNullable<StudentRiskView>["factors"], computedAt: r.computedAt.toISOString() };
}

export type RiskyStudent = { id: string; fullName: string; groupName: string | null; score: number; level: RiskLevel; critical: boolean; top: string | null };

/** Tyutorning eng xavfli talabalari (qizil, keyin sariq; ball kamayishi). */
export async function tutorRiskyStudents(tutorId: string, limit = 10): Promise<{ items: RiskyStudent[]; high: number; medium: number; computedAt: string | null }> {
  const res = rowsOf(
    await db.execute(sql`select s.id, s.full_name, g.name group_name, r.score, r.level, r.critical, r.reasons->>0 top, r.computed_at
      from tutor_students ts join students s on s.id = ts.student_id and s.hemis_active
      join student_risk_scores r on r.student_id = s.id left join groups g on g.id = s.group_id
      where ts.tutor_id = ${tutorId} and ts.valid_to is null order by r.score desc, s.full_name`),
  );
  const items = res
    .filter((r) => r.level !== "stable")
    .slice(0, limit)
    .map<RiskyStudent>((r) => ({ id: String(r.id), fullName: String(r.full_name), groupName: (r.group_name as string | null) ?? null, score: Number(r.score), level: String(r.level) as RiskLevel, critical: r.critical === true, top: (r.top as string | null) ?? null }));
  return {
    items,
    high: res.filter((r) => r.level === "high").length,
    medium: res.filter((r) => r.level === "medium").length,
    computedAt: res[0]?.computed_at ? new Date(String(res[0].computed_at)).toISOString() : null,
  };
}

/** Sozlamalar sahifasi: taqsimot (umumiy). */
export async function riskDistribution(): Promise<{ level: string; n: number }[]> {
  return rowsOf(await db.execute(sql`select level, count(*)::int n from student_risk_scores group by 1`)).map((r) => ({ level: String(r.level), n: Number(r.n) }));
}
