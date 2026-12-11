/**
 * D-132 · Taqdimot hisoblari — sof funksiyalar (DB/Next importsiz, unit testlanadi).
 * "Kub": talabalar (faol, scope + filtr) fakultet × kurs × jins × ta'lim shakli × to'lov shakli bo'yicha yig'indilar.
 * Barcha kesimlar (fakultet, kurs, jins, …) shu kubdan qayta yig'iladi — yig'indilar har doim mos keladi.
 * Ma'lumot yo'q ko'rsatkich → `null` (soxta 0 emas). ▲/▼ faqat haqiqiy oldingi davr qiymati bo'lsa.
 */

export type CubeRow = {
  faculty: string | null;
  level: string | null;
  gender: string | null;
  form: string | null;
  payment: string | null;
  n: number;
  assigned: number;
  attN: number;
  attSum: number;
  attpN: number;
  attpSum: number;
  acadN: number;
  acadDebtors: number;
  gpaN: number;
  gpaSum: number;
  gpaLow: number;
  cN: number;
  cDebtors: number;
  cDebt: number;
  cAmount: number;
  cPaid: number;
  riskN: number;
  riskHigh: number;
  riskMedium: number;
};

export const SUM_KEYS = [
  "n",
  "assigned",
  "attN",
  "attSum",
  "attpN",
  "attpSum",
  "acadN",
  "acadDebtors",
  "gpaN",
  "gpaSum",
  "gpaLow",
  "cN",
  "cDebtors",
  "cDebt",
  "cAmount",
  "cPaid",
  "riskN",
  "riskHigh",
  "riskMedium",
] as const;
export type SumKey = (typeof SUM_KEYS)[number];
export type Sums = Record<SumKey, number>;

export const emptySums = (): Sums => Object.fromEntries(SUM_KEYS.map((k) => [k, 0])) as Sums;

export function addSums(a: Sums, b: Partial<Sums>): Sums {
  const out = { ...a };
  for (const k of SUM_KEYS) out[k] += Number(b[k] ?? 0) || 0;
  return out;
}

export const round1 = (v: number | null): number | null => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
export const ratioPct = (num: number, den: number): number | null => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/** Yig'indilardan ko'rsatkichlar. Manba yo'q (maxraj 0) → null. */
export type Metrics = {
  students: number;
  assigned: number;
  unassigned: number;
  coveragePct: number | null;
  attendanceKnown: number;
  attendancePct: number | null;
  attendancePrevPct: number | null;
  academicKnown: number;
  academicDebtors: number | null;
  academicDebtPct: number | null;
  gpa: number | null;
  gpaLow: number | null;
  contractStudents: number;
  contractDebtors: number | null;
  contractDebt: number | null;
  contractPaidPct: number | null;
  riskKnown: number;
  riskHigh: number | null;
  riskMedium: number | null;
};

export function metricsOf(s: Sums): Metrics {
  return {
    students: s.n,
    assigned: s.assigned,
    unassigned: s.n - s.assigned,
    coveragePct: ratioPct(s.assigned, s.n),
    attendanceKnown: s.attN,
    attendancePct: s.attN > 0 ? round1(s.attSum / s.attN) : null,
    attendancePrevPct: s.attpN > 0 ? round1(s.attpSum / s.attpN) : null,
    academicKnown: s.acadN,
    academicDebtors: s.acadN > 0 ? s.acadDebtors : null,
    academicDebtPct: ratioPct(s.acadDebtors, s.acadN),
    gpa: s.gpaN > 0 ? Math.round((s.gpaSum / s.gpaN) * 100) / 100 : null,
    gpaLow: s.gpaN > 0 ? s.gpaLow : null,
    contractStudents: s.cN,
    contractDebtors: s.cN > 0 ? s.cDebtors : null,
    contractDebt: s.cN > 0 ? Math.round(s.cDebt) : null,
    contractPaidPct: ratioPct(s.cPaid, s.cAmount),
    riskKnown: s.riskN,
    riskHigh: s.riskN > 0 ? s.riskHigh : null,
    riskMedium: s.riskN > 0 ? s.riskMedium : null,
  };
}

export type Dim = "faculty" | "level" | "gender" | "form" | "payment";
export const NONE_KEY = "__none";

/** Kubni bitta o'lchov bo'yicha yig'ish (`null` kalit → `__none`). `keep` — qatorlarni oldindan filtrlash. */
export function groupCube(rows: readonly CubeRow[], dim: Dim, keep?: (r: CubeRow) => boolean): Map<string, Sums> {
  const out = new Map<string, Sums>();
  for (const r of rows) {
    if (keep && !keep(r)) continue;
    const k = r[dim] ?? NONE_KEY;
    out.set(k, addSums(out.get(k) ?? emptySums(), r));
  }
  return out;
}

export function totalCube(rows: readonly CubeRow[], keep?: (r: CubeRow) => boolean): Sums {
  let s = emptySums();
  for (const r of rows) if (!keep || keep(r)) s = addSums(s, r);
  return s;
}

/** O'zgarish: joriy − oldingi (foiz punkt yoki son). Ikkalasi ham bo'lmasa null. */
export type Delta = { abs: number; rel: number | null } | null;
export function deltaOf(cur: number | null | undefined, prev: number | null | undefined): Delta {
  if (cur === null || cur === undefined || prev === null || prev === undefined || !Number.isFinite(cur) || !Number.isFinite(prev)) return null;
  const abs = Math.round((cur - prev) * 10) / 10;
  return { abs, rel: prev !== 0 ? Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10 : null };
}

/* ───────── xulosalar (qoida asosida) ───────── */

export type InsightTone = "good" | "warn" | "bad" | "info";
/**
 * `value` — katta raqam (formatlangan), `label` — raqamsiz qisqa masala/fakt nomi, `sub` — bir qatorli izoh,
 * `action` — keyingi qadam (faqat ma'lumotdan kelib chiqadigan), `trend` — haqiqiy oldingi davr taqqoslashi bo'lsa.
 */
export type Insight = { id: string; tone: InsightTone; title: string; text: string; value?: string; label?: string; sub?: string; action?: string; trend?: "up" | "down" };

export type NamedMetrics = { id: string | null; name: string; m: Metrics };

export type InsightInput = {
  total: Metrics;
  faculties: readonly NamedMetrics[];
  courses: readonly NamedMetrics[];
  genders: readonly NamedMetrics[];
  kpi: { avg: number | null; evaluated: number; tutors: number; prevAvg: number | null };
  visits: { normPct: number | null; prevNormPct: number | null; count: number; prevCount: number | null; approved: number; rejected: number; pending: number };
  tutors: { active: number; withStudents: number; avgLoad: number | null; overloaded: number; underloaded: number };
  unassignedGroups: number;
  lowNormTutors: number;
};

const f1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 }).replace(/,/g, " ").replace(".", ",");
const fi = (v: number) => Math.round(v).toLocaleString("en-US").replace(/,/g, " ");
const mln = (v: number) => (Math.abs(v) >= 1_000_000_000 ? `${f1(v / 1_000_000_000)} mlrd so'm` : `${f1(v / 1_000_000)} mln so'm`);

/**
 * Yagona "eng yuqori/eng past" qoidasi (D-132): qiymat 0,1 aniqlikda yaxlitlanib solishtiriladi; tenglikda — barcha teng elementlar
 * nom bo'yicha alfavit tartibida qaytariladi (birinchisi — kanonik tanlov). Slaydlar va xulosalar shu funksiyadan foydalanadi.
 */
export function extremeBy<T extends { name: string }>(xs: readonly T[], val: (x: T) => number | null, dir: "max" | "min"): T[] {
  let bv: number | null = null;
  let out: T[] = [];
  for (const x of xs) {
    const raw = val(x);
    if (raw === null || !Number.isFinite(raw)) continue;
    const v = Math.round(raw * 10) / 10;
    if (bv === null || (dir === "max" ? v > bv : v < bv)) {
      bv = v;
      out = [x];
    } else if (v === bv) out.push(x);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "uz"));
}

function best<T extends { name: string }>(xs: readonly T[], val: (x: T) => number | null, dir: "max" | "min"): T | null {
  return extremeBy(xs, val, dir)[0] ?? null;
}

/** Fakultetlar orasida eng kamida 30 talabasi borlar (kichik guruhlar foizni buzmasin). */
const solid = (xs: readonly NamedMetrics[]) => xs.filter((x) => x.m.students >= 30 && x.id !== null);

/** "E'tiborli jihatlar" — ijobiy va diqqatga loyiq faktlar (raqamlar bilan). */
function highlightsRaw(i: InsightInput): Insight[] {
  const out: Insight[] = [];
  const t = i.total;
  const facs = solid(i.faculties);

  if (t.attendancePct !== null) {
    const d = deltaOf(t.attendancePct, t.attendancePrevPct);
    out.push({
      id: "att",
      tone: t.attendancePct >= 85 ? "good" : t.attendancePct >= 75 ? "warn" : "bad",
      title: `O'rtacha davomat ${f1(t.attendancePct)}%`,
      text: d ? `Oldingi chorakka nisbatan ${d.abs >= 0 ? "▲" : "▼"} ${f1(Math.abs(d.abs))} foiz punkt.` : "Oldingi chorak bilan taqqoslash uchun ma'lumot yo'q.",
    });
    const hi = best(facs, (x) => x.m.attendancePct, "max");
    const los = extremeBy(facs, (x) => x.m.attendancePct, "min");
    const lo = los[0];
    if (hi && lo && hi !== lo && hi.m.attendancePct! - lo.m.attendancePct! >= 1)
      out.push({
        id: "att-gap",
        tone: "info",
        title: `Davomat bo'yicha yetakchi — ${hi.name}`,
        text: `${f1(hi.m.attendancePct!)}%; eng past — ${los.map((x) => x.name).join(" va ")} (${f1(lo.m.attendancePct!)}%), farq ${f1(hi.m.attendancePct! - lo.m.attendancePct!)} p.p.`,
      });
  }
  const fem = i.genders.find((g) => /ayol|qiz|female/i.test(g.name));
  if (fem && t.students > 0)
    out.push({ id: "gender", tone: "info", title: `Talabalarning ${f1((fem.m.students / t.students) * 100)}% — qizlar`, text: `${fi(fem.m.students)} nafar qiz, ${fi(t.students - fem.m.students)} nafar boshqalar.` });
  if (t.gpa !== null) {
    const g = best(facs, (x) => x.m.gpa, "max");
    out.push({ id: "gpa", tone: t.gpa >= 3.5 ? "good" : "info", title: `O'rtacha GPA ${t.gpa.toFixed(2).replace(".", ",")}`, text: g ? `Eng yuqori — ${g.name} (${g.m.gpa!.toFixed(2).replace(".", ",")}).` : "" });
  }
  const acadBest = best(
    facs.filter((x) => x.m.academicKnown >= 30),
    (x) => x.m.academicDebtPct,
    "min",
  );
  if (acadBest && acadBest.m.academicDebtPct !== null && t.academicDebtPct !== null && acadBest.m.academicDebtPct < t.academicDebtPct)
    out.push({ id: "acad-best", tone: "good", title: `Eng past akademik qarz — ${acadBest.name}`, text: `${f1(acadBest.m.academicDebtPct)}% (universitet bo'yicha ${f1(t.academicDebtPct)}%).` });
  if (t.coveragePct !== null && t.coveragePct >= 90) out.push({ id: "coverage", tone: "good", title: `Tyutor qamrovi ${f1(t.coveragePct)}%`, text: `${fi(t.assigned)} talaba tyutorga biriktirilgan.` });
  if (i.kpi.avg !== null) {
    const d = deltaOf(i.kpi.avg, i.kpi.prevAvg);
    out.push({
      id: "kpi",
      tone: i.kpi.avg >= 70 ? "good" : "info",
      title: `KPI o'rtacha ball ${f1(i.kpi.avg)}`,
      text: `${fi(i.kpi.evaluated)} / ${fi(i.kpi.tutors)} tyutor baholangan${d ? `; oldingi chorakka nisbatan ${d.abs >= 0 ? "▲" : "▼"} ${f1(Math.abs(d.abs))}` : ""}.`,
    });
  }
  if (i.visits.count > 0) {
    const d = i.visits.prevCount !== null ? deltaOf(i.visits.count, i.visits.prevCount) : null;
    out.push({
      id: "visits",
      tone: "info",
      title: `${fi(i.visits.count)} ta tashrif qayd etilgan`,
      text: `Qabul — ${fi(i.visits.approved)}, kutilmoqda — ${fi(i.visits.pending)}, rad — ${fi(i.visits.rejected)}${d && d.rel !== null ? `; oldingi chorakka nisbatan ${d.abs >= 0 ? "▲" : "▼"} ${f1(Math.abs(d.rel))}%` : ""}.`,
    });
  }
  if (t.contractPaidPct !== null) out.push({ id: "contract", tone: t.contractPaidPct >= 80 ? "good" : "info", title: `Kontrakt to'lovi ${f1(t.contractPaidPct)}%`, text: `Jami qarz — ${mln(t.contractDebt ?? 0)} (${fi(t.contractDebtors ?? 0)} talaba).` });
  const course = best(
    i.courses.filter((c) => c.m.students >= 30),
    (x) => x.m.attendancePct,
    "max",
  );
  if (course && course.m.attendancePct !== null) out.push({ id: "course-att", tone: "info", title: `Eng yuqori davomat — ${course.name}`, text: `${f1(course.m.attendancePct)}% (${fi(course.m.students)} talaba).` });
  return out;
}

/** "E'tibor talab qiladiganlar" — muammolar (eng muhimi birinchi). */
function alertsRaw(i: InsightInput): Insight[] {
  const out: Insight[] = [];
  const t = i.total;
  const facs = solid(i.faculties);
  if (t.unassigned > 0 && t.coveragePct !== null && t.coveragePct < 95)
    out.push({
      id: "unassigned",
      tone: t.coveragePct < 80 ? "bad" : "warn",
      title: `${fi(t.unassigned)} talaba tyutorsiz (${f1(100 - t.coveragePct)}%)`,
      text: `${fi(i.unassignedGroups)} ta guruhda tyutorsiz talaba bor.${(() => {
        const w = best(facs, (x) => x.m.unassigned, "max");
        return w ? ` Eng ko'p — ${w.name} (${fi(w.m.unassigned)}).` : "";
      })()}`,
    });
  if (t.riskHigh !== null && t.riskHigh > 0) {
    const w = best(facs, (x) => x.m.riskHigh, "max");
    out.push({ id: "risk", tone: "bad", title: `Qizil zona: ${fi(t.riskHigh)} talaba`, text: `Yuqori xavf darajasi (xavf modeli).${w && w.m.riskHigh ? ` Eng ko'p — ${w.name} (${fi(w.m.riskHigh)}).` : ""}` });
  }
  const worse = facs
    .map((x) => ({ x, d: deltaOf(x.m.attendancePct, x.m.attendancePrevPct) }))
    .filter((v) => v.d && v.d.abs <= -2)
    .sort((a, b) => a.d!.abs - b.d!.abs);
  if (worse.length)
    out.push({
      id: "att-worse",
      tone: "warn",
      title: `Davomat pasaygan fakultetlar: ${worse.length} ta`,
      text: worse
        .slice(0, 3)
        .map((v) => `${v.x.name} ▼ ${f1(Math.abs(v.d!.abs))} p.p.`)
        .join("; "),
    });
  const lowAtt = facs.filter((x) => x.m.attendancePct !== null && x.m.attendancePct < 75);
  if (lowAtt.length) out.push({ id: "att-low", tone: "bad", title: "Davomat 75% dan past", text: lowAtt.map((x) => `${x.name} (${f1(x.m.attendancePct!)}%)`).join("; ") });
  if (t.academicDebtPct !== null && t.academicDebtors) {
    const w = best(facs, (x) => x.m.academicDebtPct, "max");
    out.push({
      id: "acad",
      tone: t.academicDebtPct >= 15 ? "bad" : "warn",
      title: `Akademik qarzdorlar: ${fi(t.academicDebtors)} (${f1(t.academicDebtPct)}%)`,
      text: w ? `Eng yuqori ulush — ${w.name} (${f1(w.m.academicDebtPct!)}%).` : "",
    });
  }
  if (t.contractDebt !== null && t.contractDebt > 0) {
    const w = best(facs, (x) => x.m.contractDebt, "max");
    out.push({
      id: "contract",
      tone: "warn",
      title: `Kontrakt qarzi: ${mln(t.contractDebt)}`,
      text: `${fi(t.contractDebtors ?? 0)} qarzdor talaba.${w && w.m.contractDebt ? ` Eng katta — ${w.name} (${mln(w.m.contractDebt)}, ${f1((w.m.contractDebt / t.contractDebt) * 100)}%).` : ""}`,
    });
  }
  if (i.lowNormTutors > 0) out.push({ id: "norm", tone: "warn", title: `Tashrif normasi 50% dan past: ${fi(i.lowNormTutors)} tyutor`, text: i.visits.normPct !== null ? `Umumiy bajarilish — ${f1(i.visits.normPct)}%.` : "" });
  if (i.tutors.overloaded > 0) out.push({ id: "load", tone: "warn", title: `Yuklamasi 180 dan ortiq: ${fi(i.tutors.overloaded)} tyutor`, text: i.tutors.avgLoad !== null ? `O'rtacha yuklama — ${fi(i.tutors.avgLoad)} talaba (me'yor 120–150).` : "" });
  if (i.visits.pending > 0 && i.visits.count > 0 && i.visits.pending / i.visits.count >= 0.3)
    out.push({ id: "pending", tone: "warn", title: `Tasdiqlanmagan tashriflar: ${fi(i.visits.pending)}`, text: `Qayd etilganlarning ${f1((i.visits.pending / i.visits.count) * 100)}% hali ko'rib chiqilmagan.` });
  const kd = deltaOf(i.kpi.avg, i.kpi.prevAvg);
  if (kd && kd.abs <= -2) out.push({ id: "kpi-worse", tone: "warn", title: `KPI o'rtacha ball pasaygan ▼ ${f1(Math.abs(kd.abs))}`, text: `Joriy ${f1(i.kpi.avg!)}, oldingi chorak ${f1(i.kpi.prevAvg!)}.` });
  const rank: Record<InsightTone, number> = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** Tyutor yuklamasi zonalari (me'yor 120–150, ZONE_DEFAULTS.tutorLoad). */
export const LOAD_BUCKETS = [
  { key: "lt100", label: "< 100", min: 0, max: 99 },
  { key: "100-119", label: "100–119", min: 100, max: 119 },
  { key: "120-150", label: "120–150 (me'yor)", min: 120, max: 150 },
  { key: "151-180", label: "151–180", min: 151, max: 180 },
  { key: "gt180", label: "> 180", min: 181, max: Number.POSITIVE_INFINITY },
] as const;

export function loadBuckets(loads: readonly number[]): { key: string; label: string; n: number }[] {
  return LOAD_BUCKETS.map((b) => ({ key: b.key, label: b.label, n: loads.filter((x) => x >= b.min && x <= b.max).length }));
}

const trendOf = (d: Delta): "up" | "down" | undefined => (d && d.abs !== 0 ? (d.abs > 0 ? "up" : "down") : undefined);
const short = (v: number) => (Math.abs(v) >= 1_000_000_000 ? `${f1(v / 1_000_000_000)} mlrd` : `${f1(v / 1_000_000)} mln`);
const arrow = (d: Delta) => (d ? `${d.abs >= 0 ? "▲" : "▼"} ${f1(Math.abs(d.abs))}` : "");
const names = (xs: readonly NamedMetrics[]) => xs.map((x) => x.name).join(" va ");

/** "E'tiborli jihatlar" — ijobiy va diqqatga loyiq faktlar (katta raqam + bir qatorli izoh). */
export function buildHighlights(i: InsightInput): Insight[] {
  const t = i.total;
  const facs = solid(i.faculties);
  const fem = i.genders.find((g) => /ayol|qiz|female/i.test(g.name));
  return highlightsRaw(i).map((x): Insight => {
    switch (x.id) {
      case "att": {
        const d = deltaOf(t.attendancePct, t.attendancePrevPct);
        return { ...x, value: `${f1(t.attendancePct!)}%`, label: `o'rtacha davomat${d ? ` — oldingi chorakka ${arrow(d)} p.p.` : ""}`, trend: trendOf(d) };
      }
      case "att-gap": {
        const hi = best(facs, (f) => f.m.attendancePct, "max");
        const m = /farq ([\d,]+) p\.p\./.exec(x.text);
        return { ...x, value: m ? `${m[1]} p.p.` : undefined, label: hi ? `davomatda fakultetlar farqi; yetakchi — ${hi.name}` : "davomatda fakultetlar farqi" };
      }
      case "gender":
        return { ...x, value: fem && t.students ? `${f1((fem.m.students / t.students) * 100)}%` : undefined, label: "talabalar — qizlar" };
      case "gpa": {
        const g = best(facs, (f) => f.m.gpa, "max");
        return { ...x, value: t.gpa!.toFixed(2).replace(".", ","), label: `o'rtacha GPA${g ? `; eng yuqori — ${g.name} (${g.m.gpa!.toFixed(2).replace(".", ",")})` : ""}` };
      }
      case "acad-best": {
        const g = best(
          facs.filter((f) => f.m.academicKnown >= 30),
          (f) => f.m.academicDebtPct,
          "min",
        );
        return { ...x, value: g ? `${f1(g.m.academicDebtPct!)}%` : undefined, label: g ? `eng past akademik qarz — ${g.name}` : x.title };
      }
      case "coverage":
        return { ...x, value: `${f1(t.coveragePct!)}%`, label: "tyutor qamrovi" };
      case "kpi": {
        const d = deltaOf(i.kpi.avg, i.kpi.prevAvg);
        return { ...x, value: f1(i.kpi.avg!), label: `KPI o'rtacha ball (${fi(i.kpi.evaluated)} tyutor)${d ? ` ${arrow(d)}` : ""}`, trend: trendOf(d) };
      }
      case "visits":
        return { ...x, value: fi(i.visits.count), label: `ta tashrif; qabul — ${fi(i.visits.approved)}`, trend: i.visits.prevCount !== null ? trendOf(deltaOf(i.visits.count, i.visits.prevCount)) : undefined };
      case "contract":
        return { ...x, value: `${f1(t.contractPaidPct!)}%`, label: "kontrakt to'langan" };
      case "course-att": {
        const m = /^([\d,]+)%/.exec(x.text);
        return { ...x, value: m ? `${m[1]}%` : undefined, label: x.title.replace(/^Eng yuqori davomat — /, "eng yuqori davomat — ") };
      }
      default:
        return x;
    }
  });
}

/** "E'tibor talab qiladiganlar" — muammolar (eng muhimi birinchi): masala, katta raqam, izoh, ma'lumotga asoslangan keyingi qadam. */
export function buildAlerts(i: InsightInput): Insight[] {
  const t = i.total;
  const facs = solid(i.faculties);
  return alertsRaw(i).map((x): Insight => {
    switch (x.id) {
      case "unassigned": {
        const w = best(facs, (f) => f.m.unassigned, "max");
        const need = Math.ceil(t.unassigned / 150);
        return {
          ...x,
          value: fi(t.unassigned),
          label: "Talaba tyutorsiz",
          sub: `${f1(100 - (t.coveragePct ?? 0))}% kontingent · ${fi(i.unassignedGroups)} guruh`,
          action: `≈ ${fi(need)} tyutor yetishmaydi (150 talaba/tyutor me'yorida)${w ? `; eng ko'p — ${w.name} (${fi(w.m.unassigned)})` : ""}`,
        };
      }
      case "risk": {
        const ws = extremeBy(facs, (f) => f.m.riskHigh, "max");
        return { ...x, value: fi(t.riskHigh ?? 0), label: "Qizil zona — yuqori xavf", sub: "talaba (xavf modeli)", action: ws.length && ws[0]!.m.riskHigh ? `Eng ko'p — ${names(ws)} (${fi(ws[0]!.m.riskHigh!)})` : "" };
      }
      case "att-worse": {
        const n = /: (\d+) ta$/.exec(x.title);
        return { ...x, value: n ? `${n[1]} ta` : undefined, label: "Davomati 2 p.p. dan ko'p pasaygan fakultet", sub: "oldingi chorakka nisbatan", action: x.text, trend: "down" as const };
      }
      case "att-low":
        return { ...x, value: `${x.text.split("; ").length} ta`, label: "Davomati 75% dan past fakultet", action: x.text };
      case "acad": {
        const ws = extremeBy(
          facs.filter((f) => f.m.academicKnown >= 30),
          (f) => f.m.academicDebtPct,
          "max",
        );
        const w = ws[0];
        return {
          ...x,
          value: w ? `${f1(w.m.academicDebtPct!)}%` : `${f1(t.academicDebtPct!)}%`,
          label: w ? `Akademik qarz — ${names(ws)}` : "Akademik qarzdorlar",
          sub: `jami ${fi(t.academicDebtors ?? 0)} talaba (${f1(t.academicDebtPct!)}%)`,
          action: w ? `${fi(w.m.academicDebtors ?? 0)} qarzdor talaba — fakultet bo'yicha eng yuqori ulush` : "",
        };
      }
      case "contract": {
        const w = best(facs, (f) => f.m.contractDebt, "max");
        return {
          ...x,
          value: short(t.contractDebt ?? 0),
          label: "Kontrakt qarzi, so'm",
          sub: `${fi(t.contractDebtors ?? 0)} qarzdor talaba${t.contractPaidPct !== null ? ` · ${f1(100 - t.contractPaidPct)}% to'lanmagan` : ""}`,
          action: w && w.m.contractDebt ? `Eng katta — ${w.name} (${short(w.m.contractDebt)}, ${f1((w.m.contractDebt / (t.contractDebt || 1)) * 100)}%)` : "",
        };
      }
      case "norm":
        return { ...x, value: `${fi(i.lowNormTutors)} tyutor`, label: "Tashrif normasi 50% dan past", action: x.text };
      case "load":
        return { ...x, value: `${fi(i.tutors.overloaded)} tyutor`, label: "Yuklama 180 talabadan ortiq", action: x.text };
      case "pending":
        return { ...x, value: fi(i.visits.pending), label: "Tasdiqlanmagan tashriflar", action: x.text };
      case "kpi-worse":
        return { ...x, value: f1(i.kpi.avg!), label: "KPI o'rtacha ball pasaygan", action: x.text, trend: "down" as const };
      default:
        return x;
    }
  });
}
