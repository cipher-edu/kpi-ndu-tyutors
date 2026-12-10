import "server-only";
import type { RbacContext } from "@/server/auth";
import {
  classifierAll,
  facultyOptions,
  getDashboardRating,
  getDashboardRisk,
  getDashboardSocial,
  getDashboardTutorKpi,
  getRealOverview,
  type DashboardRatingDto,
  type DashboardRiskDto,
  type DashboardSocialDto,
  type DashboardTutorKpiDto,
  type ReasonCode,
  type Sourced,
} from "@/server/monitoring";
import { attendanceZones } from "@/server/monitoring/attendance-real";
import { hasPermission, resolveScope } from "@/server/rbac";
import { one, type SearchParams } from "@/components/tutors/list";
import { lastSync, PAGE_SOURCES } from "./freshness.server";
import { load, type Loaded } from "./load.server";

/*
 * `/dashboard/[tab]` loader'lari (ARCH §9.2, dashboard-monitoring §3) — FAQAT real lokal baza (HEMIS sinxroni natijasi, D-62d):
 * B3 servislari `getRealOverview`, `getDashboard{Rating,Risk,Social,TutorKpi}`. Manba yo'q blok → `Sourced` `{ value: null, reason }`
 * (UI: "Sinxronlanmagan: <sabab>"). Filtrlar URL query'da: `faculty`, `course` (h_course kodi). Dekan — fakultet qulflangan.
 */

export const DASHBOARD_TABS = ["overview", "risk", "social", "rating", "tutor-kpi"] as const;
export type DashboardTab = (typeof DASHBOARD_TABS)[number];

export type Zone = "good" | "warn" | "bad";
export type Slice = { key: string; label: string; value: number; href?: string; zone?: Zone };
export type Faculty = { id: string; name: string };

const CONTRACT_ZONE: Record<string, Zone> = { p0: "bad", lt25: "bad", p25: "warn", p50: "warn", p75: "good", p100: "good" };

const have = <T,>(value: T): Sourced<T> => ({ value, reason: null });
const missing = <T,>(reason: ReasonCode): Sourced<T> => ({ value: null, reason });

type ContractBlock = { slices: Slice[]; students: number; paidPct: number | null; educationYear: string };
type AttendanceBlock = { zones: Slice[]; avgPct: number | null; days: number; lastDay: string | null };

export type OverviewDto = {
  students: { total: number; female: number; male: number };
  gpa: { avg: number | null; low: number; ungraded: number };
  /** E7: joriy o'quv yilida chetlatilganlar */
  expelled: Sourced<number>;
  lowAttendance: Sourced<number>;
  visits: Sourced<{ visited: number; assigned: number; notVisited: number; pct: number | null }>;
  load: Sourced<{ tutors: number; avg: number; median: number; norm: number | null; over: number }>;
  risk: Sourced<{ high: number; medium: number; critical: number }>;
  /** Turar joy turi (h_accommodation) */
  living: Slice[];
  /** Yashash holati (yashil/sariq/qizil) — faqat Tutor API */
  livingStatus: Sourced<{ slices: Slice[]; covered: number; of: number }>;
  social: Slice[];
  gpaBands: Slice[];
  gender: Slice[];
  payment: Slice[];
  regions: Slice[];
  faculties: Slice[];
  courses: { course: string; grant: number; contract: number }[];
  contract: Sourced<ContractBlock>;
  attendance: Sourced<AttendanceBlock>;
  coverage: { linkedTutors: number; totalTutors: number; tutorApi: number };
};

export type Filters = { faculty?: string; course?: string };
export type DashboardFrame = { faculties: Faculty[]; lockedFacultyId: string | null; filters: Filters; canSync: boolean };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function lockedFacultyOf(ctx: RbacContext): string | null {
  const s = resolveScope(ctx, "dashboard.read");
  return s.kind === "limited" && s.facultyIds.length === 1 && !s.self ? s.facultyIds[0]! : null;
}

/** Filtr qiymatlari faqat to'g'ri formatda uzatiladi (noto'g'ri URL → filtrsiz, 400 emas). */
function filtersOf(ctx: RbacContext, sp: SearchParams): Filters {
  const locked = lockedFacultyOf(ctx);
  const f = locked ?? one(sp, "faculty");
  const c = one(sp, "course");
  return { faculty: f && UUID_RE.test(f) ? f : undefined, course: c && /^\d{1,3}$/.test(c) ? c : undefined };
}

/** Kurs filtri variantlari — real `h_course` klassifikatori (qattiq "1–4" emas). */
export async function courseOptions(): Promise<{ value: string; label: string }[]> {
  const all = await classifierAll("h_course").catch(() => new Map<string, string>());
  return [...all].sort(([a], [b]) => a.localeCompare(b, "uz", { numeric: true })).map(([value, label]) => ({ value, label }));
}

export async function dashboardFrame(ctx: RbacContext, sp: SearchParams): Promise<DashboardFrame> {
  return {
    faculties: await facultyOptions(ctx, "dashboard.read").catch(() => []),
    lockedFacultyId: lockedFacultyOf(ctx),
    filters: filtersOf(ctx, sp),
    canSync: hasPermission(ctx, "sync.run"),
  };
}

const sync = () => lastSync(PAGE_SOURCES.dashboard);

// ───────────────────────── Umumiy ─────────────────────────

export function fetchOverview(ctx: RbacContext, sp: SearchParams): Promise<Loaded<OverviewDto | null>> {
  const f = filtersOf(ctx, sp);
  return load(async () => {
    const [r, att] = await Promise.all([
      getRealOverview(ctx, { facultyId: f.faculty, course: f.course }),
      attendanceZones(ctx, { facultyId: f.faculty, course: f.course }).catch(() => null),
    ]);
    if (r.total === 0) return null; // sinxron bo'lmagan / scope bo'sh → "Sinxronlanmagan"
    const attReason = (r.reasons.attendance ?? "not_synced") as ReasonCode;
    const contract: Sourced<ContractBlock> = r.contract.value
      ? have({
          students: r.contract.value.students,
          paidPct: r.contract.value.paidPct,
          educationYear: r.contract.value.educationYear,
          slices: r.contract.value.slices.map((x) => ({ ...x, zone: CONTRACT_ZONE[x.key], href: `/students?contract=${x.key}` })),
        })
      : missing(r.contract.reason ?? "not_synced");
    const attendance: Sourced<AttendanceBlock> = att
      ? have({
          zones: att.zones
            .filter((z) => z.key !== "none" || z.value > 0)
            .map((z) => ({ key: z.key, label: z.label, value: z.value, zone: (z.key === "none" ? "warn" : z.key) as Zone, href: z.key === "none" ? undefined : `/students?att=${z.key}` })),
          avgPct: att.avgPct,
          days: att.days,
          lastDay: att.lastDay,
        })
      : missing(attReason);
    const dto: OverviewDto = {
      students: { total: r.total, female: r.female, male: r.male },
      gpa: { avg: r.avgGpa, low: r.lowGpa, ungraded: r.ungraded },
      expelled: r.expelled,
      lowAttendance: att ? have(att.low) : missing(attReason),
      visits: r.visitCoverage,
      load: r.load,
      risk: r.risk.value ? have({ high: r.risk.value.high, medium: r.risk.value.medium, critical: r.risk.value.critical }) : missing(r.risk.reason ?? "not_computed"),
      living: r.accommodation,
      livingStatus: r.livingStatus,
      social: r.social,
      gpaBands: r.gpaBands.map((b) => ({ ...b, href: `/students?gpa=${b.key}` })),
      gender: r.gender,
      payment: r.payment,
      regions: r.regions,
      faculties: r.faculties.map((x) => ({ ...x, href: x.key === "none" ? undefined : `/dashboard/overview?faculty=${x.key}` })),
      courses: r.courses,
      contract,
      attendance,
      coverage: r.coverage,
    };
    return dto;
  }, sync());
}

// ───────────────────────── Reyting / Risk / Ijtimoiy / Tyutor KPI ─────────────────────────

const BANDS = ["excellent", "good", "satisfactory", "low", "ungraded"] as const;
const RISK_LEVELS = ["high", "medium", "stable", "critical"] as const;
const RATING_SORTS = ["-gpa", "gpa", "fullName"] as const;

function paging(f: Filters, sp: SearchParams): Record<string, string | undefined> {
  const page = Number.parseInt(one(sp, "page") ?? "1", 10);
  const size = Number.parseInt(one(sp, "size") ?? "50", 10);
  const q = one(sp, "q");
  return {
    faculty: f.faculty,
    course: f.course,
    page: page >= 1 && page <= 10_000 ? String(page) : undefined,
    size: [50, 100, 200].includes(size) ? String(size) : undefined,
    q: q ? q.slice(0, 100) : undefined,
  };
}
const pick = <T extends string>(v: string | undefined, allowed: readonly T[]): T | undefined => (v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined);

export function fetchRating(ctx: RbacContext, sp: SearchParams): Promise<Loaded<DashboardRatingDto>> {
  const p = { ...paging(filtersOf(ctx, sp), sp), band: pick(one(sp, "band"), BANDS), sort: pick(one(sp, "sort"), RATING_SORTS) };
  return load(() => getDashboardRating(ctx, p), lastSync(PAGE_SOURCES.rating));
}

export function fetchRisk(ctx: RbacContext, sp: SearchParams): Promise<Loaded<DashboardRiskDto>> {
  const p = { ...paging(filtersOf(ctx, sp), sp), level: pick(one(sp, "level"), RISK_LEVELS) };
  return load(() => getDashboardRisk(ctx, p), sync());
}

export function fetchSocial(ctx: RbacContext, sp: SearchParams): Promise<Loaded<DashboardSocialDto>> {
  const f = filtersOf(ctx, sp);
  return load(() => getDashboardSocial(ctx, { faculty: f.faculty, course: f.course }), sync());
}

/** `null` — `kpi.read` ruxsati yo'q (tab ichida "ruxsat yo'q"). */
export function fetchTutorKpi(ctx: RbacContext, sp: SearchParams): Promise<Loaded<DashboardTutorKpiDto | null>> {
  const f = filtersOf(ctx, sp);
  return load(() => (hasPermission(ctx, "kpi.read") ? getDashboardTutorKpi(ctx, { faculty: f.faculty }) : null), sync());
}
