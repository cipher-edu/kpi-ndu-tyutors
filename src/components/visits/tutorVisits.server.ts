import "server-only";
import type { RbacContext } from "@/server/auth";
import { parseListQuery } from "@/server/http/query";
import { hasPermission } from "@/server/rbac";
import { actNumbersFor, currentQuarter, listNormYears, listVisits, tutorNormProgress, VISIT_LIST_OPTIONS, type TutorNormProgress, type VisitDto } from "@/server/visits";
import { one, oneOf, type SearchParams } from "@/components/tutors/list";
import { ALL_TIME, type VisitQueue } from "./visitModal.server";
import { REVIEW_TABS, type ReviewTab } from "./data.server";

/*
 * D-124: tyutor sahifasi → "Tashriflari" (`?tab=visits`): holat tablari, chorak filtri, talaba qidiruvi, sahifalash.
 * Ma'lumot — `listVisits` (ko'ruvchining `visits.read` scope'i; dekan — o'z fakulteti talabalari). Chorak tanlanmasa — barcha davr.
 * Ko'rsatkichlar: chorakdagi (tanlangan yoki joriy) tashriflar, norma bajarilishi (D-120), ko'rib chiqish kerak (barcha davr).
 */

export type TutorVisitsData = {
  status: ReviewTab;
  counts: Record<ReviewTab, number>;
  items: VisitDto[];
  total: number;
  page: number;
  size: number;
  quarters: { id: string; name: string }[];
  /** Ko'rsatkich choragi: tanlangan, aks holda joriy. */
  statQuarter: { id: string; name: string } | null;
  quarterVisits: number | null;
  norm: TutorNormProgress | null;
  pendingAll: number;
  filtered: boolean;
  queue: VisitQueue;
  /** Tashrif akti raqami (faqat qabul qilinganlar; akt avtomatik yaratiladi) — "Hujjatni ko'rish". */
  acts: Record<string, string>;
};

export async function fetchTutorVisits(ctx: RbacContext, tutorId: string, sp: SearchParams): Promise<TutorVisitsData | null> {
  if (!hasPermission(ctx, "visits.read")) return null;
  const years = await listNormYears().catch(() => []);
  const quarters = years.flatMap((y) => y.quarters.map((q) => ({ id: q.id, name: `${y.name} · ${q.no}-chorak`, startsOn: q.startsOn, endsOn: q.endsOn })));
  const qSel = quarters.find((x) => x.id === one(sp, "quarter")) ?? null;
  const cur = qSel ?? (await currentQuarter().catch(() => null));
  const statQ = cur ? (quarters.find((x) => x.id === cur.id) ?? { id: cur.id, name: cur.name, startsOn: cur.startsOn, endsOn: cur.endsOn }) : null;
  const win = (q: { startsOn: string; endsOn: string }) => ({ from: new Date(`${q.startsOn}T00:00:00+05:00`), to: new Date(`${q.endsOn}T23:59:59.999+05:00`) });
  const window = qSel ? win(qSel) : ALL_TIME();
  const status = oneOf(sp, "status", REVIEW_TABS) ?? "all";
  const search = one(sp, "q")?.slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(one(sp, "page") ?? "1", 10) || 1));
  const sizeRaw = Number.parseInt(one(sp, "size") ?? "50", 10);
  const size = [50, 100, 200].includes(sizeRaw) ? sizeRaw : 50;

  const params = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ "filter[tutorId]": tutorId, ...extra });
    if (search) p.set("q", search);
    return parseListQuery(p, VISIT_LIST_OPTIONS);
  };
  const count = async (st: ReviewTab) => (await listVisits(ctx, params({ size: "1", ...(st === "all" ? {} : { "filter[reviewStatus]": st }) }), window)).total;
  const [counts4, list, quarterVisits, pendingAll, norm] = await Promise.all([
    Promise.all(REVIEW_TABS.map(count)),
    listVisits(ctx, params({ sort: "-visitedAt", page: String(page), size: String(size), ...(status === "all" ? {} : { "filter[reviewStatus]": status }) }), window),
    statQ ? listVisits(ctx, parseListQuery(new URLSearchParams({ "filter[tutorId]": tutorId, size: "1" }), VISIT_LIST_OPTIONS), win(statQ)).then((r) => r.total) : Promise.resolve(null),
    listVisits(ctx, parseListQuery(new URLSearchParams({ "filter[tutorId]": tutorId, "filter[reviewStatus]": "pending", size: "1" }), VISIT_LIST_OPTIONS), ALL_TIME()).then((r) => r.total),
    statQ ? tutorNormProgress(tutorId, statQ.startsOn, statQ.endsOn).catch(() => null) : Promise.resolve(null),
  ]);
  // D-127: xonadon a'zolari ham umumiy akt raqamini oladi (bitta so'rov).
  const acts = await actNumbersFor(list.items.filter((v) => v.review.status === "approved").map((v) => v.id));
  return {
    acts,
    status,
    counts: { all: counts4[0], pending: counts4[1], approved: counts4[2], rejected: counts4[3] },
    items: list.items,
    total: list.total,
    page,
    size,
    quarters: quarters.map((x) => ({ id: x.id, name: x.name })),
    statQuarter: statQ ? { id: statQ.id, name: statQ.name } : null,
    quarterVisits,
    norm,
    pendingAll,
    filtered: Boolean(qSel || search),
    queue: { tutorId, ...(qSel ? { from: window.from.toISOString(), to: window.to.toISOString() } : {}) },
  };
}
