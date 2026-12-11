import "server-only";
import type { RbacContext } from "@/server/auth";
import { parseListQuery } from "@/server/http/query";
import { facultyOptions, type ReasonCode, type Sourced } from "@/server/monitoring";
import { hasPermission, resolveScope } from "@/server/rbac";
import { actNumbersFor, listNormCategories, listNormYears, listVisits, parseWindow, tutorStudentVisits, type TutorStudentVisits, VISIT_LIST_OPTIONS, VISITS_BY_TUTOR_OPTIONS, visitsByTutor, type VisitDto, type VisitsByTutorRow } from "@/server/visits";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { load, type Loaded } from "@/components/dashboard/load.server";
import { one, oneOf, type SearchParams } from "@/components/tutors/list";

/*
 * Tashrif loader'lari (people-visits, ARCH §9.2) — B3 `listVisits`, `visitsByTutor`, `notVisitedStudents` (ERP `visits` +
 * `tutor_students` biriktirishi; HEMIS chaqirilmaydi). Biriktirish yo'q → qamrov "Sinxronlanmagan: no_tutor_links" (0% emas).
 * Davr: `period=30|90` kun yoki standart — o'quv yili boshidan.
 */

export const VISIT_VIEWS = ["by-tutor", "all", "students"] as const;
export type VisitView = (typeof VISIT_VIEWS)[number];
const COVERAGE = ["green", "yellow", "red"] as const;
const PERIODS = ["30", "90"] as const;
/** D-120: tasdiqlash tablari. */
export const REVIEW_TABS = ["all", "pending", "approved", "rejected"] as const;
export type ReviewTab = (typeof REVIEW_TABS)[number];

export type Paged<T> = { items: T[]; total: number; page: number; size: number };
export type VisitSummary = {
  visits: number;
  coverage: Sourced<{ visited: number; assigned: number; notVisited: number; pct: number | null }>;
  redTutors: number | null;
};

export type VisitsResult = {
  view: VisitView;
  summary: VisitSummary;
  byTutor: Paged<VisitsByTutorRow> | null;
  all: Paged<VisitDto> | null;
  /** D-127: "Hujjat" ustuni — qabul qilingan tashrif id → akt raqami (bitta so'rov). */
  acts: Record<string, string>;
  sort: string | null;
  faculties: { id: string; name: string }[];
  lockedFacultyId: string | null;
  filtered: boolean;
  /** Davr tanlangan (aks holda tashriflar o'quv yili boshidan) — I-QX10. */
  periodSelected: boolean;
  /** D-120: tasdiqlash tabi va soni (joriy filtrlar bilan). */
  status: ReviewTab;
  statusCounts: Record<ReviewTab, number>;
  /** D-120: filtr variantlari — chorak (`kpi_periods`), kategoriya, tyutor (oynadagi tashrif egalari). */
  quarters: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  tutors: { id: string; name: string }[];
  /** `visits.review` — qabul/rad tugmalari va ommaviy qabul. */
  canReview: boolean;
  /** D-124: modal "Keyingi ko'rib chiqilmagan" navbati — ro'yxat filtri bilan bir xil. */
  queue: { tutorId?: string; facultyId?: string; categoryId?: string; from?: string; to?: string };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const covBand = (c: number | null) => (c == null ? null : c >= 80 ? "green" : c >= 50 ? "yellow" : "red");

/** Toshkent bo'yicha bugundan N kun oldingi sana (YYYY-MM-DD). */
function daysAgo(n: number, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now.getTime() - n * 86_400_000));
}

function lockedFacultyOf(ctx: RbacContext): string | null {
  const s = resolveScope(ctx, "visits.read");
  return s.kind === "limited" && s.facultyIds.length === 1 && !s.self ? s.facultyIds[0]! : null;
}

/** Barcha tyutor qatorlari (≤ bir necha yuz) — xulosa va qamrov filtri uchun. */
async function allByTutor(ctx: RbacContext, params: URLSearchParams, window: { from: Date; to: Date }): Promise<VisitsByTutorRow[]> {
  const out: VisitsByTutorRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const p = new URLSearchParams(params);
    p.set("page", String(page));
    p.set("size", "200");
    const r = await visitsByTutor(ctx, parseListQuery(p, VISITS_BY_TUTOR_OPTIONS), window);
    out.push(...r.items);
    if (out.length >= r.total || r.items.length === 0) break;
  }
  return out;
}

export function fetchVisits(ctx: RbacContext, sp: SearchParams, opts: { view?: VisitView } = {}): Promise<Loaded<VisitsResult>> {
  return load(async () => {
    const locked = lockedFacultyOf(ctx);
    const facultyRaw = locked ?? one(sp, "faculty");
    const faculty = facultyRaw && UUID_RE.test(facultyRaw) ? facultyRaw : undefined;
    const coverage = oneOf(sp, "coverage", COVERAGE);
    const period = oneOf(sp, "period", PERIODS);
    const q = one(sp, "q")?.slice(0, 100);
    const view = opts.view ?? oneOf(sp, "view", VISIT_VIEWS) ?? "by-tutor";
    const page = Math.max(1, Math.min(10_000, Number.parseInt(one(sp, "page") ?? "1", 10) || 1));
    const sizeRaw = Number.parseInt(one(sp, "size") ?? "50", 10);
    const size = [50, 100, 200].includes(sizeRaw) ? sizeRaw : 50;
    // D-120: chorak (kpi davri) tanlansa — oyna aynan chorak sanalari.
    const [years, cats] = await Promise.all([listNormYears().catch(() => []), listNormCategories().catch(() => [])]);
    const quarters = years.flatMap((y) => y.quarters.map((q) => ({ id: q.id, name: `${y.name} · ${q.no}-chorak`, startsOn: q.startsOn, endsOn: q.endsOn })));
    const quarterRaw = one(sp, "quarter");
    const quarter = quarters.find((q) => q.id === quarterRaw) ?? null;
    const window = quarter
      ? parseWindow(new URLSearchParams({ from: quarter.startsOn, to: quarter.endsOn }), new Date(`${quarter.endsOn}T23:59:59+05:00`))
      : parseWindow(new URLSearchParams(period ? { from: daysAgo(Number(period)) } : {}));
    const status = oneOf(sp, "status", REVIEW_TABS) ?? "all";
    const tidRaw = one(sp, "tid");
    const tid = tidRaw && UUID_RE.test(tidRaw) ? tidRaw : undefined;
    const catRaw = one(sp, "category");
    const category = catRaw && cats.some((c) => c.id === catRaw) ? catRaw : undefined;

    const base = new URLSearchParams();
    if (faculty) base.set("filter[facultyId]", faculty);
    // Ro'yxat filtrlari (tyutor, kategoriya) — faqat "Barcha tashriflar"/"Tashriflarim" jadvaliga va tab sonlariga.
    const listBase = new URLSearchParams(base);
    if (tid) listBase.set("filter[tutorId]", tid);
    if (category) listBase.set("filter[categoryId]", category);

    // Xulosa: barcha tyutorlar (scope + fakultet) — qamrov = Σ tashrif etilgan / Σ biriktirilgan (o'rtacha foizlar emas).
    const [tutorsAll, visitsCount, faculties] = await Promise.all([
      allByTutor(ctx, base, window),
      listVisits(ctx, parseListQuery(new URLSearchParams([...base, ["size", "1"]]), VISIT_LIST_OPTIONS), window).then((r) => r.total),
      facultyOptions(ctx, "visits.read").catch(() => []),
    ]);
    const assigned = tutorsAll.reduce((a, r) => a + r.students, 0);
    const visited = tutorsAll.reduce((a, r) => a + r.visitedStudents, 0);
    const summary: VisitSummary = {
      visits: visitsCount,
      coverage:
        assigned > 0
          ? { value: { visited, assigned, notVisited: assigned - visited, pct: Math.round((visited / assigned) * 1000) / 10 }, reason: null }
          : { value: null, reason: "no_tutor_links" as ReasonCode },
      redTutors: assigned > 0 ? tutorsAll.filter((r) => covBand(r.coveragePct) === "red").length : null,
    };
    const filtered = Boolean(q || (!locked && faculty) || coverage || period || quarter || tid || category);
    const countOf = async (st: ReviewTab) => {
      const p = new URLSearchParams([...listBase, ["size", "1"]]);
      if (st !== "all") p.set("filter[reviewStatus]", st);
      return (await listVisits(ctx, parseListQuery(p, VISIT_LIST_OPTIONS), window)).total;
    };
    const [cAll, cPending, cApproved, cRejected] = await Promise.all(REVIEW_TABS.map(countOf));
    const tutorOpts = tutorsAll.filter((r) => r.visits > 0).map((r) => ({ id: r.tutorId, name: r.fullName })).sort((x, y) => x.name.localeCompare(y.name, "uz"));
    const common = {
      view,
      summary,
      faculties,
      lockedFacultyId: locked,
      filtered,
      periodSelected: Boolean(period || quarter),
      status,
      statusCounts: { all: cAll, pending: cPending, approved: cApproved, rejected: cRejected },
      quarters: quarters.map((x) => ({ id: x.id, name: x.name })),
      categories: cats.map((c) => ({ id: c.id, name: c.name })),
      tutors: tutorOpts,
      canReview: hasPermission(ctx, "visits.review"),
      queue: { tutorId: tid, facultyId: faculty, categoryId: category, from: window.from.toISOString(), to: window.to.toISOString() },
    };

    // Tyutor rejimi "Talabalarim" — jadval `fetchTutorStudentVisits` dan (bu yerda faqat kartalar).
    if (view === "students") return { ...common, sort: null, byTutor: null, all: null, acts: {} };

    if (view === "by-tutor") {
      const sortRaw = one(sp, "sort");
      const sort = sortRaw && VISITS_BY_TUTOR_OPTIONS.sortable.includes(sortRaw.replace(/^-/, "")) ? sortRaw : "coveragePct";
      const p = new URLSearchParams(base);
      p.set("sort", sort);
      if (q) p.set("q", q);
      const rows = (await allByTutor(ctx, p, window)).filter((r) => !coverage || covBand(r.coveragePct) === coverage);
      const last = Math.max(1, Math.ceil(rows.length / size));
      const pg = Math.min(page, last);
      return { ...common, sort, all: null, acts: {}, byTutor: { items: rows.slice((pg - 1) * size, pg * size), total: rows.length, page: pg, size } };
    }

    const sortRaw = one(sp, "sort");
    const sort = sortRaw && VISIT_LIST_OPTIONS.sortable.includes(sortRaw.replace(/^-/, "")) ? sortRaw : "-visitedAt";
    const p = new URLSearchParams(listBase);
    p.set("sort", sort);
    p.set("page", String(page));
    p.set("size", String(size));
    if (status !== "all") p.set("filter[reviewStatus]", status);
    const r = await listVisits(ctx, parseListQuery(p, VISIT_LIST_OPTIONS), window);
    const acts = await actNumbersFor(r.items.filter((v) => v.review.status === "approved").map((v) => v.id));
    return { ...common, sort, byTutor: null, acts, all: { items: r.items, total: r.total, page, size } };
  }, lastSync(PAGE_SOURCES.visits));
}

export const STUDENT_SHOW = ["all", "visited", "not_visited"] as const;
export type StudentShow = (typeof STUDENT_SHOW)[number];
export type StudentVisitsPanelData = TutorStudentVisits & { show: StudentShow; windowLabel: string };

/**
 * Tyutor talabalari kesimida tashrif holati (`?tutor=<id>&show=all|visited|not_visited`). Har filtr faqat o'z yozuvlarini qaytaradi
 * (server tomonida filtrlanadi). Noto'g'ri id / scope tashqarisi → `null` (drawer ochilmaydi).
 */
export function fetchTutorStudentVisits(ctx: RbacContext, tutorId: string, sp: SearchParams): Promise<Loaded<StudentVisitsPanelData | null>> {
  return load(async () => {
    if (!UUID_RE.test(tutorId)) return null;
    const period = oneOf(sp, "period", PERIODS);
    const show = oneOf(sp, "show", STUDENT_SHOW) ?? "all";
    const window = parseWindow(new URLSearchParams(period ? { from: daysAgo(Number(period)) } : {}));
    const r = await tutorStudentVisits(ctx, tutorId, window, show).catch((e: unknown) => {
      if ((e as { code?: string })?.code === "NOT_FOUND") return null;
      throw e;
    });
    if (!r) return null;
    return { ...r, show, windowLabel: period ? `oxirgi ${period} kun` : "o'quv yili boshidan" };
  }, lastSync(PAGE_SOURCES.visits));
}
