import "server-only";
import type { RbacContext } from "@/server/auth";
import { parseListQuery } from "@/server/http/query";
import { facultyOptions, type ReasonCode, type Sourced } from "@/server/monitoring";
import { resolveScope } from "@/server/rbac";
import { listVisits, parseWindow, tutorStudentVisits, type TutorStudentVisits, VISIT_LIST_OPTIONS, VISITS_BY_TUTOR_OPTIONS, visitsByTutor, type VisitDto, type VisitsByTutorRow } from "@/server/visits";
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
  sort: string | null;
  faculties: { id: string; name: string }[];
  lockedFacultyId: string | null;
  filtered: boolean;
  /** Davr tanlangan (aks holda tashriflar o'quv yili boshidan) — I-QX10. */
  periodSelected: boolean;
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
    const window = parseWindow(new URLSearchParams(period ? { from: daysAgo(Number(period)) } : {}));

    const base = new URLSearchParams();
    if (faculty) base.set("filter[facultyId]", faculty);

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
    const filtered = Boolean(q || (!locked && faculty) || coverage || period);
    const common = { view, summary, faculties, lockedFacultyId: locked, filtered, periodSelected: Boolean(period) };

    // Tyutor rejimi "Talabalarim" — jadval `fetchTutorStudentVisits` dan (bu yerda faqat kartalar).
    if (view === "students") return { ...common, sort: null, byTutor: null, all: null };

    if (view === "by-tutor") {
      const sortRaw = one(sp, "sort");
      const sort = sortRaw && VISITS_BY_TUTOR_OPTIONS.sortable.includes(sortRaw.replace(/^-/, "")) ? sortRaw : "coveragePct";
      const p = new URLSearchParams(base);
      p.set("sort", sort);
      if (q) p.set("q", q);
      const rows = (await allByTutor(ctx, p, window)).filter((r) => !coverage || covBand(r.coveragePct) === coverage);
      const last = Math.max(1, Math.ceil(rows.length / size));
      const pg = Math.min(page, last);
      return { ...common, sort, all: null, byTutor: { items: rows.slice((pg - 1) * size, pg * size), total: rows.length, page: pg, size } };
    }

    const sortRaw = one(sp, "sort");
    const sort = sortRaw && VISIT_LIST_OPTIONS.sortable.includes(sortRaw.replace(/^-/, "")) ? sortRaw : "-visitedAt";
    const p = new URLSearchParams(base);
    p.set("sort", sort);
    p.set("page", String(page));
    p.set("size", String(size));
    const r = await listVisits(ctx, parseListQuery(p, VISIT_LIST_OPTIONS), window);
    return { ...common, sort, byTutor: null, all: { items: r.items, total: r.total, page, size } };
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
