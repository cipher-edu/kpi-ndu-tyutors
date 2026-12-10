import "server-only";
import type { RbacContext } from "@/server/auth";
import {
  applicationsByTutor,
  applicationsSummary,
  APP_STATUSES,
  APPS_BY_TUTOR_SORT,
  APPS_SORT,
  directionOptions,
  getApplication,
  listApplications,
  tutorHasToken,
  type ApplicationDto,
  type AppFilters,
  type AppsByTutorRow,
  type AppStatus,
  type AppSummary,
} from "@/server/applications";
import { facultyOptions } from "@/server/monitoring";
import { hasPermission, resolveScope } from "@/server/rbac";
import { load, type Loaded } from "@/components/dashboard/load.server";
import { isTutorOnly } from "@/components/tutors/data.server";
import { one, oneOf, type SearchParams } from "@/components/tutors/list";

/*
 * Arizalar monitoringi loader'i (P6). Manba — FAQAT lokal `social_applications` (B3 servis), HEMIS chaqirilmaydi.
 * URL: `?view=by-tutor|all&faculty&status&direction&tutor&q&waitGt&sort&page&size` · drawer `?app=<id>`.
 * Tyutor — "Arizalarim": faqat `all` ko'rinish, o'z talabalari; token yo'q → aniq holat.
 */

export const APP_VIEWS = ["by-tutor", "all"] as const;
export type AppView = (typeof APP_VIEWS)[number];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_FILTER = APP_STATUSES.filter((s) => s !== "other");

export type ApplicationsResult = {
  view: AppView;
  tutorMode: boolean;
  /** Tyutor rejimi: o'z HEMIS tokeni bormi. */
  tutorToken: boolean | null;
  summary: AppSummary;
  byTutor: { items: AppsByTutorRow[]; total: number; page: number; size: number } | null;
  all: { items: ApplicationDto[]; total: number; page: number; size: number } | null;
  detail: ApplicationDto | null;
  sort: string;
  faculties: { id: string; name: string }[];
  lockedFacultyId: string | null;
  directions: string[];
  filtered: boolean;
  /** `/settings/sync` ga havola ko'rsatish (faqat `sync.run` egasi). */
  canSync: boolean;
  /** HEMIS xodim portali (tasdiqlash/rad etish shu yerda) — sozlanmagan bo'lsa null. */
  hemisPortalUrl: string | null;
  onlyWithData: boolean;
};

function lockedFacultyOf(ctx: RbacContext): string | null {
  const s = resolveScope(ctx, "applications.read");
  return s.kind === "limited" && s.facultyIds.length === 1 && !s.self ? s.facultyIds[0]! : null;
}

/** HEMIS xodim portali manzili (faqat origin; env o'zgaruvchisi runtime'da, fayl o'qilmaydi). */
function hemisPortal(): string | null {
  const v = process.env.HEMIS_EMPLOYEE_PORTAL_URL?.trim();
  if (!v) return null;
  try {
    return new URL(v).origin;
  } catch {
    return null;
  }
}

function parseSort<T extends string>(raw: string | undefined, allowed: readonly T[], def: T, defDir: "asc" | "desc"): { field: T; dir: "asc" | "desc"; str: string } {
  const f = raw?.replace(/^-/, "");
  if (raw && f && (allowed as readonly string[]).includes(f)) return { field: f as T, dir: raw.startsWith("-") ? "desc" : "asc", str: raw };
  return { field: def, dir: defDir, str: `${defDir === "desc" ? "-" : ""}${def}` };
}

export function fetchApplications(ctx: RbacContext, sp: SearchParams): Promise<Loaded<ApplicationsResult>> {
  return load(async () => {
    const tutorMode = isTutorOnly(ctx);
    const locked = lockedFacultyOf(ctx);
    const facultyRaw = locked ?? one(sp, "faculty");
    const tutorRaw = one(sp, "tutor");
    const waitRaw = Number.parseInt(one(sp, "waitGt") ?? "", 10);
    const f: AppFilters = {
      facultyId: facultyRaw && UUID_RE.test(facultyRaw) ? facultyRaw : undefined,
      tutorId: !tutorMode && tutorRaw && UUID_RE.test(tutorRaw) ? tutorRaw : undefined,
      status: oneOf(sp, "status", STATUS_FILTER) as AppStatus | undefined,
      direction: one(sp, "direction")?.slice(0, 64),
      q: one(sp, "q")?.slice(0, 100),
      waitGt: Number.isFinite(waitRaw) && waitRaw >= 0 && waitRaw <= 365 ? waitRaw : undefined,
    };
    const view: AppView = tutorMode ? "all" : (oneOf(sp, "view", APP_VIEWS) ?? (f.tutorId ? "all" : "by-tutor"));
    const page = Math.max(1, Math.min(10_000, Number.parseInt(one(sp, "page") ?? "1", 10) || 1));
    const sizeRaw = Number.parseInt(one(sp, "size") ?? "50", 10);
    const size = [50, 100, 200].includes(sizeRaw) ? sizeRaw : 50;
    const onlyWithData = !tutorMode && one(sp, "data") !== "all";
    const appId = one(sp, "app");

    const [summary, faculties, directions, tutorToken, detail] = await Promise.all([
      applicationsSummary(ctx, { facultyId: f.facultyId, tutorId: f.tutorId }),
      tutorMode ? Promise.resolve([]) : facultyOptions(ctx, "applications.read").catch(() => []),
      directionOptions(ctx).catch(() => []),
      tutorMode ? tutorHasToken(ctx) : Promise.resolve(null),
      appId && UUID_RE.test(appId) ? getApplication(ctx, appId).catch(() => null) : Promise.resolve(null),
    ]);
    const filtered = Boolean(f.q || f.status || f.direction || f.waitGt != null || f.tutorId || (!locked && f.facultyId));
    const common = {
      view,
      tutorMode,
      tutorToken,
      summary,
      detail,
      faculties,
      lockedFacultyId: locked,
      directions,
      filtered,
      canSync: hasPermission(ctx, "sync.run"),
      hemisPortalUrl: hemisPortal(),
      onlyWithData,
    };

    if (view === "by-tutor") {
      const s = parseSort(one(sp, "sort"), APPS_BY_TUTOR_SORT, "pending", "desc");
      const rows = await applicationsByTutor(ctx, f, { field: s.field, dir: s.dir }, onlyWithData);
      const last = Math.max(1, Math.ceil(rows.length / size));
      const pg = Math.min(page, last);
      return { ...common, sort: s.str, all: null, byTutor: { items: rows.slice((pg - 1) * size, pg * size), total: rows.length, page: pg, size } };
    }
    const s = parseSort(one(sp, "sort"), APPS_SORT, f.waitGt != null ? "waitDays" : "submittedAt", "desc");
    const r = await listApplications(ctx, f, { page, size }, { field: s.field, dir: s.dir });
    return { ...common, sort: s.str, byTutor: null, all: { items: r.items, total: r.total, page, size } };
  }, null);
}
