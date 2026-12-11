/**
 * K1 · Avtomatik metrikalar — FAQAT lokal real bazadan (HEMIS sinxroni yozgan jadvallar; so'rov ichida HEMIS chaqirilmaydi).
 * Davr oralig'i `[starts_on, ends_on]` (Toshkent). Manba yo'q → `null` (dvigatel: "ma'lumot yo'q"), soxta 0 emas.
 *
 *  visits.norm_fulfillment_pct (D-120) = Σ_talaba min(davr choragida QABUL QILINGAN tashriflar, norma) / Σ norma × 100;
 *                        norma — admin "Tashrif normalari" (kategoriya × chorak), norma 0 talabalar maxrajga kirmaydi; Σ norma = 0 →
 *                        "qo'llanilmaydi" (null + izoh) yoki sozlama bo'yicha to'liq ball. Faol (nashr qilingan, o'zgarmas) 501 modelidagi
 *                        `visits.coverage_pct` kaliti SHU ta'rif bilan qayta aniqlangan (taxallus).
 *  attendance.pct       = tyutor guruhlarining davrdagi kunlik qatnashish foizi, dars soni bo'yicha tortilgan (`attendance_group_daily`)
 *  academic.pass_pct    = akademik qarzi yo'q talabalar / fan ma'lumoti bor talabalar × 100 (`student_academic`, davr o'quv yili)
 *  parents.contacts_count (D-126) = davrdagi ota-ona aloqa jurnali yozuvlari soni (`parent_contacts`, `contacted_on` davr ichida).
 *                        IXTIYORIY metrika: faqat model mezoni so'raganda hisoblanadi (`opts.optional`) — faol modellarning
 *                        kirish xeshi o'zgarmasin (qayta hisobda soxta "o'zgardi" bo'lmasin).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { normFulfillmentByTutor, NORM_METRIC_ALIASES, NORM_THRESHOLD_METRIC } from "../visits/norms";
import { contactsCountByTutor } from "../parents/service";

/**
 * Lokal manbasi bor metrikalar (kalit → manba). Modeldagi `auto_metric` kaliti bu ro'yxatda bo'lmasa — "manba yo'q"
 * (tizimda hali hisoblanmaydi; soxta 0 emas). Taxalluslar (656 shabloni) — aynan bir xil ta'rif, bir xil hisob.
 */
export const METRIC_SOURCES: Record<string, { label: string; source: string }> = {
  "visits.norm_fulfillment_pct": { label: "Tashrif normasi bajarilishi", source: "ERP tashriflari (faqat qabul qilingan) / admin tashrif normalari (D-120)" },
  "visits.coverage_pct": { label: "Tashrif normasi bajarilishi", source: "ERP tashriflari (faqat qabul qilingan) / admin tashrif normalari (D-120, qayta aniqlangan)" },
  "attendance.pct": { label: "Davomat", source: "HEMIS davomat sinxroni (attendance_group_daily)" },
  "attendance.avg_pct": { label: "Davomat", source: "HEMIS davomat sinxroni (attendance_group_daily)" },
  "academic.pass_pct": { label: "Qarzsiz talabalar", source: "HEMIS o'zlashtirish sinxroni (student_academic)" },
  "academic.no_debt_pct": { label: "Qarzsiz talabalar", source: "HEMIS o'zlashtirish sinxroni (student_academic)" },
  "parents.contacts_count": { label: "Ota-onalar bilan aloqalar soni", source: "ERP ota-ona aloqa jurnali (D-126)" },
};

/** D-126: faqat so'ralganda hisoblanadigan metrikalar (mavjud natijalar kirish xeshini o'zgartirmaydi). */
export const OPTIONAL_METRICS = ["parents.contacts_count"] as const;
export const PARENTS_METRIC = "parents.contacts_count";
/** 501-son nizom VI.a "Ota-onalar bilan aloqa…" mezoni (komissiya bahosi) — norma oynasida tizim ko'rsatkichi beriladi. */
export const PARENTS_CRITERION_RE = /ota-?ona/i;

/** Model mezonlari ishlatadigan ixtiyoriy metrikalar. */
export function optionalMetricsUsed(criteria: readonly { kind: string; config: unknown }[]): string[] {
  const keys = new Set<string>();
  for (const c of criteria) {
    const m = (c.config as { metric?: unknown } | null)?.metric;
    if (c.kind === "auto_metric" && typeof m === "string" && (OPTIONAL_METRICS as readonly string[]).includes(m)) keys.add(m);
  }
  return [...keys];
}

export function metricHasSource(key: string | null | undefined): boolean {
  return !!key && Object.prototype.hasOwnProperty.call(METRIC_SOURCES, key);
}

export type MetricValues = {
  studentCount: number;
  metrics: Record<string, number | null>;
  details: Record<string, { num?: number; den?: number; note?: string }>;
};

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** O'quv yili kodi (HEMIS `education_year` — boshlanish yili): sentyabrdan boshlanadi. */
export function educationYearOf(ymd: string): string {
  const [y, m] = ymd.split("-").map(Number);
  return String(m >= 9 ? y : y - 1);
}

export async function buildMetrics(tutorIds: string[], startsOn: string, endsOn: string, opts: { optional?: readonly string[] } = {}): Promise<Map<string, MetricValues>> {
  const out = new Map<string, MetricValues>();
  for (const id of tutorIds) out.set(id, { studentCount: 0, metrics: {}, details: {} });
  if (!tutorIds.length) return out;
  const ids = sql.join(
    tutorIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const year = educationYearOf(startsOn);

  const [students, norms, attendance, academic] = await Promise.all([
    db.execute(sql`
      select ts.tutor_id, count(distinct ts.student_id)::int n
        from tutor_students ts
       where ts.tutor_id in (${ids}) and ts.valid_from <= ${endsOn}::date and (ts.valid_to is null or ts.valid_to >= ${startsOn}::date)
       group by 1`),
    normFulfillmentByTutor(tutorIds, startsOn, endsOn),
    db.execute(sql`
      select tg.tutor_id,
             sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) pct,
             count(*)::int days
        from tutor_groups tg
        join groups g on g.id = tg.group_id
        join attendance_group_daily d on d.group_hemis_id = g.hemis_id
       where tg.tutor_id in (${ids}) and tg.valid_from <= ${endsOn}::date and (tg.valid_to is null or tg.valid_to >= ${startsOn}::date)
         and d.day between ${startsOn}::date and ${endsOn}::date and d.total_percent is not null
       group by 1`),
    db.execute(sql`
      select ts.tutor_id,
             count(*) filter (where a.subjects > 0)::int den,
             count(*) filter (where a.subjects > 0 and coalesce(a.debt_subjects, 0) = 0)::int num
        from tutor_students ts
        join student_academic a on a.student_id = ts.student_id and a.education_year = ${year}
       where ts.tutor_id in (${ids}) and ts.valid_from <= ${endsOn}::date and (ts.valid_to is null or ts.valid_to >= ${startsOn}::date)
       group by 1`),
  ]);

  for (const r of rowsOf(students)) {
    const m = out.get(String(r.tutor_id));
    if (m) m.studentCount = n(r.n) ?? 0;
  }
  for (const [id, m] of out) {
    const f = norms.byTutor.get(id);
    for (const key of NORM_METRIC_ALIASES) {
      m.metrics[key] = f?.value == null ? null : r2(f.value);
      m.details[key] = { num: f?.num ?? 0, den: f?.den ?? 0, ...(f?.note ? { note: f.note } : {}) };
    }
    // Admin to'liq ball chegarasi — kirish xeshiga kiradi (o'zgarsa natija qayta hisoblanadi).
    m.metrics[NORM_THRESHOLD_METRIC] = norms.settings.fullThresholdPct;
    m.metrics["attendance.pct"] = m.metrics["attendance.avg_pct"] = null;
    m.metrics["academic.pass_pct"] = m.metrics["academic.no_debt_pct"] = null;
  }
  for (const r of rowsOf(attendance)) {
    const m = out.get(String(r.tutor_id));
    const pct = n(r.pct);
    if (m && pct !== null) m.metrics["attendance.pct"] = m.metrics["attendance.avg_pct"] = r2(pct);
  }
  for (const r of rowsOf(academic)) {
    const m = out.get(String(r.tutor_id));
    const den = n(r.den) ?? 0;
    if (m && den > 0) {
      const num = n(r.num) ?? 0;
      m.metrics["academic.pass_pct"] = m.metrics["academic.no_debt_pct"] = r2((num / den) * 100);
      m.details["academic.pass_pct"] = m.details["academic.no_debt_pct"] = { num, den };
    }
  }
  if (opts.optional?.includes(PARENTS_METRIC)) {
    const pc = await contactsCountByTutor(tutorIds, startsOn, endsOn);
    for (const [id, m] of out) {
      const v = pc.get(id) ?? 0;
      m.metrics[PARENTS_METRIC] = v;
      m.details[PARENTS_METRIC] = { num: v };
    }
  }
  return out;
}

/**
 * D-120: nashr qilingan modeldagi tashrif mezonlari (metrika `visits.norm_fulfillment_pct` yoki qayta aniqlangan `visits.coverage_pct`,
 * `linear_to_threshold`) uchun hisob paytidagi moslash: to'liq ball chegarasi — admin sozlamasi (standart 80%), izoh — norma bajarilishi.
 * DB'dagi model (va `model_hash`) o'zgarmaydi; chegara kirish xeshiga `visits.norm_threshold_pct` orqali kiradi.
 */
export function applyVisitNormOverrides<M extends { blocks: { criteria: { kind: string; config: unknown; explain?: { uz: string; ru?: string; en?: string } }[] }[] }>(model: M, thresholdPct: number): M {
  const keys = NORM_METRIC_ALIASES as readonly string[];
  return {
    ...model,
    blocks: model.blocks.map((b) => ({
      ...b,
      criteria: b.criteria.map((c) => {
        const cfg = c.config as { metric?: string; transform?: string; threshold?: number };
        if (c.kind !== "auto_metric" || !cfg.metric || !keys.includes(cfg.metric) || cfg.transform !== "linear_to_threshold") return c;
        return {
          ...c,
          config: { ...cfg, threshold: thresholdPct },
          explain: { uz: `Bajarilish {pct}% — {num}/{den} tashrif normasi (faqat qabul qilingan tashriflar); ${thresholdPct}%+ maksimal ball → {points}/{max}` },
        };
      }),
    })),
  };
}
