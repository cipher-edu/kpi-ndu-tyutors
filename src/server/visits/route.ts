/**
 * D-126 · "Bugungi marshrut" (tyutor, `/visits/route`).
 *
 *  - Joriy chorak (D-120 `currentQuarter`) bo'yicha normasi bajarilmagan talabalar (`studentNormRows`: norma > 0 va
 *    hisoblangan < norma). Chorakda hech bir talabaga norma qo'yilmagan bo'lsa — chorakda qabul qilingan tashrifi yo'q talabalar
 *    (D-121 haftalik eslatma qoidasi bilan bir xil; sahifada ochiq yoziladi).
 *  - Nuqta manbai (ustuvorlik): ERP yashash nuqtasi (D-125 `student_living`, joyida GPS) → shu tyutorning oxirgi joyidagi
 *    (onlayn emas, rad etilmagan) tashrif GPS'i → HEMIS koordinatasi (D-63, ~1 km, "taxminiy" — klasterlashda ishlatilmaydi).
 *  - Klaster: ≤ 50 m (aniq nuqtalar) yoki bir xil normallashtirilgan manzil (serverda ochiladi, klientga YUBORILMAYDI) →
 *    bitta to'xtash = "xonadon tashrifi" taklifi (D-120, ≤ 1 + 10 talaba).
 *  - Tartib (eng yaqin qo'shni) — klientda joriy GPS bilan (`route-calc.ts`), xarita — kalitsiz Yandex vidjeti (raqamli belgilar).
 * Ruxsat: `visits.create` (faqat tyutor) + nuqtalar `students.read_sensitive` (tyutor — o'z talabalari).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { ForbiddenError } from "../http/errors";
import type { Actor } from "../http/service";
import { hasPermission, requirePermission } from "../rbac";
import { open as openSealed } from "../security/secret-box";
import { currentQuarter, studentNormRows, type QuarterRef } from "./norms";
import { clusterStops, type RoutePoint } from "./route-calc";
import { HOUSEHOLD_MAX, normalizeAddress } from "./service";

export type GeoSource = "living" | "visit" | "hemis";

export type RoutePlanStudent = {
  id: string;
  fullName: string;
  groupName: string | null;
  categoryName: string | null;
  norm: number;
  counted: number;
  pending: number;
  point: RoutePoint | null;
  geoSource: GeoSource | null;
};

export type RoutePlanStop = { key: string; point: RoutePoint | null; approx: boolean; students: RoutePlanStudent[] };

export type RoutePlan = {
  quarter: QuarterRef | null;
  mode: "norm" | "no_norm";
  stops: RoutePlanStop[];
  /** Nuqtasi yo'q to'xtashlar (bir xil manzil bo'yicha guruhlangan bo'lishi mumkin). */
  noGeo: RoutePlanStop[];
  total: number;
  householdMax: number;
};

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

export async function tutorRoutePlan(actor: Actor, today = new Date().toISOString().slice(0, 10)): Promise<RoutePlan> {
  requirePermission(actor, "visits.create");
  if (!actor.tutorId) throw new ForbiddenError("Marshrut faqat tyutor profili bilan");
  const tutorId = actor.tutorId;
  const quarter = await currentQuarter(today);
  const empty: RoutePlan = { quarter, mode: "norm", stops: [], noGeo: [], total: 0, householdMax: HOUSEHOLD_MAX };
  if (!quarter) return empty;
  const { rows } = await studentNormRows([tutorId], [quarter]);
  // Hozir biriktirilgan talabalar (chorak ichida ketganlar marshrutga kirmaydi).
  const current = new Set(
    rowsOf(await db.execute(sql`select student_id from tutor_students where tutor_id = ${tutorId}::uuid and valid_to is null`)).map((r) => String(r.student_id)),
  );
  const mine = rows.filter((r) => current.has(r.studentId));
  const withNorm = mine.some((r) => r.norm > 0);
  const todo = withNorm ? mine.filter((r) => r.norm > 0 && r.counted < r.norm) : mine.filter((r) => r.approved < 1);
  if (!todo.length) return { ...empty, mode: withNorm ? "norm" : "no_norm" };
  const ids = todo.map((r) => r.studentId);
  const sensitive = hasPermission(actor, "students.read_sensitive");
  const geoRows = sensitive
    ? rowsOf(
        await db.execute(sql`
        select s.id, s.geo_lat h_lat, s.geo_lng h_lng, s.current_address_enc h_addr, sl.geo_lat l_lat, sl.geo_lng l_lng, sl.address_enc l_addr,
               (select array[v.geo_lat, v.geo_lng] from visits v where v.student_id = s.id and v.tutor_id = ${tutorId}::uuid and v.deleted_at is null
                  and v.kind <> 'online' and v.review_status <> 'rejected' and v.geo_lat is not null order by v.visited_at desc limit 1) v_pt
          from students s left join student_living sl on sl.student_id = s.id
         where s.id in (${sql.join(
           ids.map((x) => sql`${x}::uuid`),
           sql`, `,
         )})`),
      )
    : [];
  const geoBy = new Map(geoRows.map((g) => [String(g.id), g]));
  const items = todo.map((r) => {
    const g = geoBy.get(r.studentId);
    let point: RoutePoint | null = null;
    let src: GeoSource | null = null;
    const vpt = Array.isArray(g?.v_pt) ? (g!.v_pt as unknown[]) : null;
    if (g?.l_lat != null && g.l_lng != null) {
      point = { lat: Number(g.l_lat), lng: Number(g.l_lng) };
      src = "living";
    } else if (vpt && vpt[0] != null && vpt[1] != null) {
      point = { lat: Number(vpt[0]), lng: Number(vpt[1]) };
      src = "visit";
    } else if (g?.h_lat != null && g.h_lng != null) {
      point = { lat: Number(g.h_lat), lng: Number(g.h_lng) };
      src = "hemis";
    }
    let addr: string | null = null;
    if (g) {
      addr = (typeof g.l_addr === "string" ? openSealed(g.l_addr, "student_living.address_enc") : null) ?? (typeof g.h_addr === "string" ? openSealed(g.h_addr, "students.current_address_enc") : null);
    }
    const student: RoutePlanStudent = {
      id: r.studentId,
      fullName: r.fullName,
      groupName: r.groupName,
      categoryName: r.categoryName,
      norm: r.norm,
      counted: r.counted,
      pending: r.pending,
      point: point ? { lat: r6(point.lat), lng: r6(point.lng) } : null,
      geoSource: src,
    };
    // Klasterlash: faqat aniq nuqta (HEMIS ~1 km emas) yoki bir xil manzil.
    return { id: r.studentId, point: src && src !== "hemis" ? point : null, addressKey: normalizeAddress(addr), student };
  });
  const clusters = clusterStops(items);
  const stops: RoutePlanStop[] = [];
  const noGeo: RoutePlanStop[] = [];
  for (const c of clusters) {
    // Xonadon chegarasi: 1 + HOUSEHOLD_MAX — kattaroq klaster bo'laklarga bo'linadi.
    const all = c.students.map((x) => x.student).sort((a, b) => a.fullName.localeCompare(b.fullName, "uz"));
    for (let i = 0; i < all.length; i += HOUSEHOLD_MAX + 1) {
      const part = all.slice(i, i + HOUSEHOLD_MAX + 1);
      const approxPt = part.find((s) => s.point)?.point ?? null;
      const point = c.point ? { lat: r6(c.point.lat), lng: r6(c.point.lng) } : approxPt;
      const stop: RoutePlanStop = { key: `${c.key}:${i}`, point, approx: !c.point && !!approxPt, students: part };
      (point ? stops : noGeo).push(stop);
    }
  }
  return { quarter, mode: withNorm ? "norm" : "no_norm", stops, noGeo, total: todo.length, householdMax: HOUSEHOLD_MAX };
}
