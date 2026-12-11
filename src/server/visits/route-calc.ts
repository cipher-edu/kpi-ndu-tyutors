/**
 * D-126 · "Bugungi marshrut" — sof hisob (DB'siz, unit test qilinadi).
 *  - `clusterStops`: yaqin nuqtalar (≤ 50 m, zanjir bo'yicha — union-find) yoki bir xil normallashtirilgan manzil kaliti
 *    bitta to'xtash joyiga birlashadi → "bitta xonadon tashrifi" taklifi (D-120 xonadon, ≤ 1 + 10 talaba).
 *  - `nearestNeighborOrder`: oddiy eng yaqin qo'shni evristikasi (joriy GPS'dan boshlab; start yo'q — birinchi nuqtadan).
 */
export const CLUSTER_RADIUS_M = 50;

export type RoutePoint = { lat: number; lng: number };
export type RouteStudent = { id: string; point: RoutePoint | null; addressKey?: string | null };
export type RouteStop<T extends RouteStudent = RouteStudent> = { key: string; point: RoutePoint | null; students: T[] };

export function haversineM(a: RoutePoint, b: RoutePoint): number {
  const R = 6_371_000;
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Talabalar → to'xtash joylari. Nuqtasi yo'q va manzil kaliti yakka bo'lganlar — alohida (nuqtasiz) to'xtash. */
export function clusterStops<T extends RouteStudent>(list: readonly T[], radiusM = CLUSTER_RADIUS_M): RouteStop<T>[] {
  const parent = list.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.addressKey && a.addressKey === b.addressKey) union(i, j);
      else if (a.point && b.point && haversineM(a.point, b.point) <= radiusM) union(i, j);
    }
  }
  const groups = new Map<number, T[]>();
  list.forEach((s, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), s]);
  });
  return [...groups.values()].map((students) => {
    const pts = students.map((s) => s.point).filter((p): p is RoutePoint => !!p);
    const point = pts.length ? { lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length } : null;
    return { key: students.map((s) => s.id).sort()[0], point, students };
  });
}

/** Eng yaqin qo'shni tartibi (nuqtasi bor to'xtashlar). Qaytaradi: tartiblangan ro'yxat va har bosqich masofasi (m). */
export function nearestNeighborOrder<S extends { point: RoutePoint | null }>(stops: readonly S[], start: RoutePoint | null): { stop: S; legM: number | null }[] {
  const left = stops.filter((s) => s.point);
  const out: { stop: S; legM: number | null }[] = [];
  let cur = start;
  while (left.length) {
    let best = 0;
    if (cur) {
      let bd = Infinity;
      left.forEach((s, i) => {
        const d = haversineM(cur!, s.point!);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
    }
    const [s] = left.splice(best, 1);
    out.push({ stop: s, legM: cur ? Math.round(haversineM(cur, s.point!)) : null });
    cur = s.point;
  }
  return out;
}
