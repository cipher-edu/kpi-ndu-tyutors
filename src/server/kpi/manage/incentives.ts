/**
 * K2 · Rag'bat/ustama (`/kpi/incentives`, KP P11; 501-ilova2 §8; NORMATIVE §4).
 *  - Manba — K1 `kpi_results` (A toifa + `bonus_cap_pct`); ERP summa hisoblamaydi, faqat bazaviy oylik foizi.
 *  - Qoidalar: davr × toifa → foiz (≤ toifa chegarasi). "Toifa bo'yicha to'ldirish" — mavjud qiymat ustidan yozmaydi.
 *  - Qoniqarsiz / baholanmagan — ustama yo'q ("Intizomiy taklif" — avtomatik jazo emas).
 *  - Tasdiqlash: faqat davr `closed` (natija `final`), buyruq № va sana majburiy, taklif qiluvchi ≠ tasdiqlovchi (D-106 B-5).
 */
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../db/client";
import { incentiveRules, incentives } from "../../../db/schema/kpi-incentives";
import { kpiPeriods, kpiScales } from "../../../db/schema/kpi";
import { audit, badTransition, fail, n, need, notFound, nOrNull, num, rowsOf, text, todayTashkent, uuid, ymd, type Actor } from "./common";

export type ScaleInfo = { code: string; name: string; minScore: number; capPct: number | null; sortOrder: number };

export type IncentiveRow = {
  tutorId: string;
  fullName: string;
  faculty: string | null;
  facultyId: string | null;
  rank: number | null;
  tied: boolean;
  scoreA: number;
  rawA: number;
  total: number;
  categoryCode: string | null;
  categoryName: string;
  forced: boolean;
  capPct: number | null;
  resultStatus: "provisional" | "final";
  incentive: { percent: number; status: "proposed" | "approved"; orderNo: string | null; orderDate: string | null; proposedBy: string | null; approvedBy: string | null; proposedById: string | null } | null;
};

export type IncentivesView = {
  period: { id: string; name: string; status: string; aVersionId: string | null };
  scales: ScaleInfo[];
  rules: Record<string, number>;
  rows: IncentiveRow[];
};

const NO_BONUS = new Set(["unsatisfactory", "not_evaluated"]);

/** Ustama berilmaydigan toifa (chegara 0/null yoki qoniqarsiz/baholanmagan). */
export function noBonus(code: string | null, cap: number | null): boolean {
  return !code || NO_BONUS.has(code) || cap === null || cap <= 0;
}

/**
 * I-QX03: `/kpi/incentives` standart davri — oxirgi yopilgan (closed/archived) davr; bo'lmasa joriy ochiq (open/review)
 * davr (bugunni qamragan, chorak ustun); bo'lmasa null (ro'yxatdagi birinchisi).
 */
export async function defaultIncentivePeriodId(): Promise<string | null> {
  const [r] = rowsOf(
    await db.execute(sql`
      select id from kpi_periods
       where deleted_at is null and status in ('closed', 'archived', 'open', 'review')
       order by (status in ('closed', 'archived')) desc,
                (status in ('closed', 'archived'))::int * extract(epoch from coalesce(closed_at, ends_on::timestamptz)) desc,
                (current_date between starts_on and ends_on) desc, (kind = 'quarter') desc, starts_on desc
       limit 1`),
  );
  return r ? String(r.id) : null;
}

export async function loadIncentives(periodId: string): Promise<IncentivesView | null> {
  const [p] = await db.select().from(kpiPeriods).where(eq(kpiPeriods.id, periodId)).limit(1);
  if (!p || p.deletedAt) return null;
  const scales = p.aVersionId ? await db.select().from(kpiScales).where(eq(kpiScales.versionId, p.aVersionId)) : [];
  const sc: ScaleInfo[] = scales
    .map((s) => ({ code: s.code, name: s.name.uz, minScore: n(s.minScore), capPct: nOrNull(s.bonusCapPct), sortOrder: s.sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const rules = await db.select().from(incentiveRules).where(eq(incentiveRules.periodId, periodId));
  const r = rowsOf(
    await db.execute(sql`
      select kr.tutor_id, e.full_name, t.faculty_id, d.name->>'uz' as faculty, kr.score_a, kr.raw_a, kr.total, kr.category_code, kr.category_forced, kr.bonus_cap_pct, kr.status,
        i.percent, i.status as i_status, i.order_no, i.order_date, i.proposed_by, pu.name as proposed_name, au.name as approved_name
      from kpi_results kr
      join tutors t on t.id = kr.tutor_id join employees e on e.id = t.employee_id
      left join departments d on d.id = t.faculty_id
      left join incentives i on i.period_id = kr.period_id and i.tutor_id = kr.tutor_id
      left join users pu on pu.id = i.proposed_by left join users au on au.id = i.approved_by
      where kr.period_id = ${periodId}
      order by (kr.category_code = 'not_evaluated') nulls last, kr.total desc, kr.score_a desc, kr.raw_a desc, e.full_name asc, t.id asc`),
  );
  const scaleName = (code: string | null) => (code === "not_evaluated" ? "Baholanmagan" : (sc.find((s) => s.code === code)?.name ?? code ?? "—"));
  // D-86: (total, A, rawA) teng → bir xil o'rin; not_evaluated — o'rinsiz
  let prev: string | null = null;
  let prevRank = 0;
  const rows: IncentiveRow[] = r.map((x, i) => {
    const evaluated = x.category_code !== "not_evaluated";
    const key = `${n(x.total)}|${n(x.score_a)}|${n(x.raw_a)}`;
    const rank = evaluated ? (key === prev ? prevRank : i + 1) : null;
    if (evaluated) {
      prev = key;
      prevRank = rank ?? prevRank;
    }
    const d = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
    return {
      tutorId: String(x.tutor_id),
      fullName: String(x.full_name),
      faculty: (x.faculty as string | null) ?? null,
      facultyId: (x.faculty_id as string | null) ?? null,
      rank,
      tied: false,
      scoreA: n(x.score_a),
      rawA: n(x.raw_a),
      total: n(x.total),
      categoryCode: (x.category_code as string | null) ?? null,
      categoryName: scaleName((x.category_code as string | null) ?? null),
      forced: x.category_forced === true,
      capPct: nOrNull(x.bonus_cap_pct),
      resultStatus: x.status === "final" ? "final" : "provisional",
      incentive:
        x.percent === null || x.percent === undefined
          ? null
          : {
              percent: n(x.percent),
              status: x.i_status === "approved" ? "approved" : "proposed",
              orderNo: (x.order_no as string | null) ?? null,
              orderDate: d(x.order_date),
              proposedBy: (x.proposed_name as string | null) ?? null,
              approvedBy: (x.approved_name as string | null) ?? null,
              proposedById: (x.proposed_by as string | null) ?? null,
            },
    };
  });
  const counts = new Map<number, number>();
  rows.forEach((x) => x.rank !== null && counts.set(x.rank, (counts.get(x.rank) ?? 0) + 1));
  rows.forEach((x) => (x.tied = x.rank !== null && (counts.get(x.rank) ?? 0) > 1));
  return {
    period: { id: p.id, name: p.name, status: p.status, aVersionId: p.aVersionId },
    scales: sc,
    rules: Object.fromEntries(rules.map((x) => [x.categoryCode, n(x.percent)])),
    rows,
  };
}

async function periodOr404(periodId: string) {
  const [p] = await db.select().from(kpiPeriods).where(eq(kpiPeriods.id, periodId)).limit(1);
  if (!p || p.deletedAt) return notFound("Davr topilmadi");
  return p;
}

/** Toifa qoidasi (foiz ≤ toifa chegarasi). */
export async function saveRule(ctx: Actor, periodId: unknown, categoryCode: unknown, percent: unknown): Promise<void> {
  need(ctx, "kpi.incentives.manage");
  const pid = uuid(periodId, "Davr", "periodId");
  const p = await periodOr404(pid);
  if (!p.aVersionId) return fail("Davrga A-blok modeli biriktirilmagan");
  const [s] = await db.select().from(kpiScales).where(and(eq(kpiScales.versionId, p.aVersionId), eq(kpiScales.code, String(categoryCode ?? "")))).limit(1);
  if (!s) return fail("Toifa topilmadi", "categoryCode");
  const cap = nOrNull(s.bonusCapPct);
  if (noBonus(s.code, cap)) return fail(`"${s.name.uz}" toifasiga ustama berilmaydi`, "percent");
  const pct = num(percent, "Foiz", "percent", { min: 0, max: cap ?? 100, step: 0.5 });
  await db
    .insert(incentiveRules)
    .values({ periodId: pid, categoryCode: s.code, percent: pct, capPct: cap, createdBy: ctx.userId })
    .onConflictDoUpdate({ target: [incentiveRules.periodId, incentiveRules.categoryCode], set: { percent: pct, capPct: cap } });
  await audit(ctx, "kpi.incentive.rule", "kpi_period", pid, { category: s.code, percent: pct, cap });
}

/** Qoidalar bo'yicha taklif to'ldirish — mavjud (taklif/tasdiq) qiymatlar ustidan yozilmaydi. */
export async function fillByCategory(ctx: Actor, periodId: unknown): Promise<{ created: number; skipped: number }> {
  need(ctx, "kpi.incentives.manage");
  const pid = uuid(periodId, "Davr", "periodId");
  const v = await loadIncentives(pid);
  if (!v) return notFound("Davr topilmadi");
  if (!Object.keys(v.rules).length) return fail("Avval toifalar bo'yicha foiz qoidalarini kiriting");
  const toCreate = v.rows.filter((r) => !r.incentive && !noBonus(r.categoryCode, r.capPct) && v.rules[r.categoryCode ?? ""] !== undefined);
  if (toCreate.length) {
    await db
      .insert(incentives)
      .values(
        toCreate.map((r) => ({
          periodId: pid,
          tutorId: r.tutorId,
          categoryCode: r.categoryCode ?? "",
          bonusCapPct: r.capPct,
          percent: Math.min(v.rules[r.categoryCode ?? ""] ?? 0, r.capPct ?? 0),
          status: "proposed",
          proposedBy: ctx.userId,
        })),
      )
      .onConflictDoNothing();
  }
  const skipped = v.rows.length - toCreate.length;
  await audit(ctx, "kpi.incentive.fill", "kpi_period", pid, { created: toCreate.length, skipped });
  return { created: toCreate.length, skipped };
}

/** Bitta tyutor foizi (taklif). Tasdiqlanganini o'zgartirish — faqat yangi buyruq bilan (bu yerda taqiq). */
export async function setPercent(ctx: Actor, periodId: unknown, tutorId: unknown, percent: unknown): Promise<void> {
  need(ctx, "kpi.incentives.manage");
  const pid = uuid(periodId, "Davr", "periodId");
  const tid = uuid(tutorId, "Tyutor", "tutorId");
  const v = await loadIncentives(pid);
  if (!v) return notFound("Davr topilmadi");
  const row = v.rows.find((r) => r.tutorId === tid);
  if (!row) return notFound("Bu tyutor uchun natija yo'q");
  if (row.incentive?.status === "approved") return badTransition("Tasdiqlangan ustama o'zgartirilmaydi — yangi buyruq kerak");
  if (noBonus(row.categoryCode, row.capPct)) return fail(`"${row.categoryName}" toifasiga ustama berilmaydi`, "percent");
  const cap = row.capPct ?? 0;
  const raw = typeof percent === "string" ? percent.trim() : percent;
  if (raw === "" || raw === null || raw === undefined) {
    await db.delete(incentives).where(and(eq(incentives.periodId, pid), eq(incentives.tutorId, tid), eq(incentives.status, "proposed")));
    await audit(ctx, "kpi.incentive.clear", "kpi_period", pid, { tutorId: tid });
    return;
  }
  const pct = Number(String(raw).replace(",", "."));
  if (!Number.isFinite(pct) || pct < 0) return fail("Foiz: son kiriting", "percent");
  if (pct > cap) return fail(`Ustama ${cap}% dan oshmasligi kerak (toifa: ${row.categoryName})`, "percent");
  const value = num(pct, "Foiz", "percent", { min: 0, max: cap, step: 0.5 });
  await db
    .insert(incentives)
    .values({ periodId: pid, tutorId: tid, categoryCode: row.categoryCode ?? "", bonusCapPct: row.capPct, percent: value, status: "proposed", proposedBy: ctx.userId })
    .onConflictDoUpdate({ target: [incentives.periodId, incentives.tutorId], set: { percent: value, proposedBy: ctx.userId, bonusCapPct: row.capPct, categoryCode: row.categoryCode ?? "", version: sql`${incentives.version} + 1` } });
  await audit(ctx, "kpi.incentive.propose", "kpi_period", pid, { tutorId: tid, percent: value, cap });
}

/** Tasdiqlash (bulk): davr yopilgan; o'zi taklif qilganlar chiqariladi. */
export async function approveIncentives(ctx: Actor, periodId: unknown, input: { tutorIds: string[] | "all"; orderNo: unknown; orderDate: unknown }): Promise<{ approved: number; skippedOwn: number }> {
  need(ctx, "kpi.incentives.manage");
  const pid = uuid(periodId, "Davr", "periodId");
  const p = await periodOr404(pid);
  if (p.status !== "closed" && p.status !== "archived") return badTransition("Ustama faqat davr yopilgandan keyin tasdiqlanadi");
  const orderNo = text(input.orderNo, "Buyruq №", "orderNo", { max: 40 });
  const orderDate = ymd(input.orderDate, "Buyruq sanasi", "orderDate");
  if (orderDate > todayTashkent()) return fail("Buyruq sanasi kelajakda bo'lishi mumkin emas", "orderDate");
  const proposed = await db
    .select({ tutorId: incentives.tutorId, proposedBy: incentives.proposedBy })
    .from(incentives)
    .where(and(eq(incentives.periodId, pid), eq(incentives.status, "proposed"), ...(input.tutorIds === "all" ? [] : [inArray(incentives.tutorId, input.tutorIds.length ? input.tutorIds : ["00000000-0000-0000-0000-000000000000"])])));
  const own = proposed.filter((x) => x.proposedBy === ctx.userId);
  const ok = proposed.filter((x) => x.proposedBy !== ctx.userId).map((x) => x.tutorId);
  if (!proposed.length) return fail("Tasdiqlanadigan taklif yo'q");
  if (!ok.length) return fail("O'zingiz taklif qilgan ustamani tasdiqlay olmaysiz — boshqa vakolatli shaxs tasdiqlaydi");
  await db
    .update(incentives)
    .set({ status: "approved", orderNo, orderDate, approvedBy: ctx.userId, approvedAt: new Date(), version: sql`${incentives.version} + 1` })
    .where(and(eq(incentives.periodId, pid), eq(incentives.status, "proposed"), inArray(incentives.tutorId, ok)));
  await audit(ctx, "kpi.incentive.approve", "kpi_period", pid, { approved: ok.length, skippedOwn: own.length, orderNo, orderDate });
  return { approved: ok.length, skippedOwn: own.length };
}
