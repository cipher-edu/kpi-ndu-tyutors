/**
 * K1 · Reyting snapshot (ARCH §6 #50): davr yopilganda (`transitionPeriod close`) reyting qotiriladi — o'rin, ball, toifa
 * va F.I.O. bilan. O'zgarmas: qayta ochib yopilsa yangi snapshot (`seq + 1`), eskisi tarixda qoladi.
 * `/kpi/rating?tab=history` — snapshotlar ro'yxati va tanlangan snapshot jadvali (scope: dekan — o'z fakulteti).
 */
import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { kpiPeriods } from "../../db/schema/kpi";
import { kpiRatingSnapshots, kpiResults, type RatingSnapshotRow } from "../../db/schema/rating";
import { NotFoundError } from "../http/errors";
import { assertUuid, type Actor } from "../http/service";
import { hasPermission, resolveScope } from "../rbac";
import { isFeatureEnabled } from "../settings";
import { ENGINE_VERSION } from "./engine";
import { getRating } from "./results";

const SYSTEM_GRANTS = [{ role: "leadership" as const, scopeKind: "global" as const, facultyId: null }];

/** Davr reytingini qotiradi (yopishda). Natija yo'q → null (bo'sh snapshot yozilmaydi). */
export async function snapshotRating(periodId: string, takenBy: string | null, reason: "close" | "manual" | "appeal" = "close"): Promise<{ id: string; seq: number; n: number } | null> {
  const r = await getRating({ userId: takenBy ?? "00000000-0000-0000-0000-000000000000", tutorId: null, grants: SYSTEM_GRANTS }, { periodId });
  if (r.state !== "ok" || r.period.id !== periodId) return null;
  const rows: RatingSnapshotRow[] = r.rows.map((x) => ({
    tutorId: x.tutorId,
    fullName: x.fullName,
    facultyId: x.facultyId,
    facultyName: x.facultyName,
    rank: x.rank,
    rankLabel: x.rankLabel,
    A: x.A,
    rawA: x.rawA,
    B: x.B,
    total: x.total,
    categoryCode: x.categoryCode,
    categoryLabel: x.categoryLabel,
    categoryForced: x.categoryForced,
  }));
  const [{ next }] = (await db
    .select({ next: sql<number>`coalesce(max(${kpiRatingSnapshots.seq}), 0)::int + 1` })
    .from(kpiRatingSnapshots)
    .where(eq(kpiRatingSnapshots.periodId, periodId))) as [{ next: number }];
  const [row] = await db
    .insert(kpiRatingSnapshots)
    .values({ periodId, seq: next, reason, takenBy, engineVersion: ENGINE_VERSION, modelHash: (await db.select({ h: kpiResults.modelHash }).from(kpiResults).where(eq(kpiResults.periodId, periodId)).limit(1))[0]?.h ?? null, n: r.n, notEvaluated: r.notEvaluatedCount, stats: r.stats, rows })
    .returning({ id: kpiRatingSnapshots.id });
  return { id: row.id, seq: next, n: r.n };
}

export type SnapshotListItem = { id: string; periodId: string; periodName: string; seq: number; reason: string; takenAt: string; takenByName: string | null; n: number; notEvaluated: number };

export type RatingHistoryDto =
  | { state: "forbidden" }
  | { state: "feature_off" }
  | {
      state: "ok";
      snapshots: SnapshotListItem[];
      selected: (SnapshotListItem & { rows: RatingSnapshotRow[]; stats: { mean: number; median: number } | null }) | null;
      myTutorId: string | null;
    };

export async function ratingHistory(actor: Actor, opts: { snapshotId?: string | null }): Promise<RatingHistoryDto> {
  if (!hasPermission(actor, "kpi.rating.read")) return { state: "forbidden" };
  const sc = resolveScope(actor, "kpi.rating.read");
  const isTutorView = sc.kind === "limited" && sc.self && sc.facultyIds.length === 0;
  if (isTutorView && !(await isFeatureEnabled("rating.visible_to_tutors"))) return { state: "feature_off" };
  const list = await db
    .select({
      s: {
        id: kpiRatingSnapshots.id,
        periodId: kpiRatingSnapshots.periodId,
        seq: kpiRatingSnapshots.seq,
        reason: kpiRatingSnapshots.reason,
        takenAt: kpiRatingSnapshots.takenAt,
        n: kpiRatingSnapshots.n,
        notEvaluated: kpiRatingSnapshots.notEvaluated,
      },
      periodName: kpiPeriods.name,
      takenByName: sql<string | null>`(select u.name from users u where u.id = ${kpiRatingSnapshots.takenBy})`,
    })
    .from(kpiRatingSnapshots)
    .innerJoin(kpiPeriods, eq(kpiPeriods.id, kpiRatingSnapshots.periodId))
    .orderBy(desc(kpiPeriods.startsOn), desc(kpiRatingSnapshots.seq));
  const snapshots: SnapshotListItem[] = list.map(({ s, periodName, takenByName }) => ({ ...s, periodName, takenAt: s.takenAt.toISOString(), takenByName }));
  let selected: Extract<RatingHistoryDto, { state: "ok" }>["selected"] = null;
  const pick = opts.snapshotId ? assertUuid(opts.snapshotId) : snapshots[0]?.id;
  if (pick) {
    const meta = snapshots.find((x) => x.id === pick);
    if (!meta) throw new NotFoundError();
    const [full] = await db.select({ rows: kpiRatingSnapshots.rows, stats: kpiRatingSnapshots.stats }).from(kpiRatingSnapshots).where(eq(kpiRatingSnapshots.id, pick)).limit(1);
    const visible = (r: RatingSnapshotRow) =>
      isTutorView || sc.kind === "all" ? true : sc.kind === "limited" ? (!!r.facultyId && sc.facultyIds.includes(r.facultyId)) || (sc.self && r.tutorId === actor.tutorId) : false;
    selected = { ...meta, rows: (full?.rows ?? []).filter(visible), stats: full?.stats ?? null };
  }
  return { state: "ok", snapshots, selected, myTutorId: actor.tutorId };
}
