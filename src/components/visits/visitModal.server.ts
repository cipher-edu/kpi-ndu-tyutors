import "server-only";
import type { RbacContext } from "@/server/auth";
import { parseListQuery } from "@/server/http/query";
import { hasPermission } from "@/server/rbac";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { loadActDocument, type ActDocData } from "./act.server";
import { getVisit, listVisitFiles, listVisits, lockedPeriodOf, visitHistory, VISIT_LIST_OPTIONS, type VisitDetail, type VisitDto, type VisitFilesView, type VisitHistoryItem } from "@/server/visits";

/*
 * D-124: tashrif modali (`?visit=<id>`) ma'lumoti — tyutor sahifasi "Tashriflari" va `/visits` ro'yxati uchun umumiy.
 * Ruxsatlar mavjud servislar orqali: ko'rish — `visits.read` scope (begona → null, modal ochilmaydi), suratlar —
 * `students.read_sensitive` (+ har ochish audit `visit.photo.view`, API'da), qaror — `visits.review` (o'zinikini emas, yopilgan chorak emas).
 * "Keyingi ko'rib chiqilmagan" — joriy ro'yxat filtri ichidagi navbatdagi `pending` (ko'ruvchi o'zi tasdiqlay oladiganlari).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isVisitId = (v: string | undefined | null): v is string => !!v && UUID_RE.test(v);

/** Navbat filtri — ro'yxat filtri bilan bir xil (tyutor, fakultet, kategoriya, davr). */
export type VisitQueue = { tutorId?: string; facultyId?: string; categoryId?: string; from?: string; to?: string };

export const ALL_TIME = (): { from: Date; to: Date } => ({ from: new Date("2000-01-01T00:00:00+05:00"), to: new Date(Date.now() + 86_400_000) });

export type VisitModalData = {
  v: VisitDetail;
  files: VisitFilesView;
  household: VisitDto[];
  history: VisitHistoryItem[];
  lockedBy: string | null;
  own: boolean;
  canDecide: boolean;
  canReview: boolean;
  nextId: string | null;
  pendingLeft: number;
};

const notFound = (e: unknown) => ["NOT_FOUND", "FORBIDDEN", "VALIDATION"].includes(String((e as { code?: string })?.code));

async function nextPending(ctx: RbacContext, queue: VisitQueue, currentId: string): Promise<{ id: string | null; left: number }> {
  const p = new URLSearchParams({ sort: "-visitedAt", size: "200", "filter[reviewStatus]": "pending" });
  if (queue.tutorId) p.set("filter[tutorId]", queue.tutorId);
  if (queue.facultyId) p.set("filter[facultyId]", queue.facultyId);
  if (queue.categoryId) p.set("filter[categoryId]", queue.categoryId);
  const all = ALL_TIME();
  const window = { from: queue.from ? new Date(queue.from) : all.from, to: queue.to ? new Date(queue.to) : all.to };
  const r = await listVisits(ctx, parseListQuery(p, VISIT_LIST_OPTIONS), window);
  const ids = r.items.filter((x) => !(ctx.tutorId && x.tutorId === ctx.tutorId)).map((x) => x.id);
  const idx = ids.indexOf(currentId);
  const rest = ids.filter((x) => x !== currentId);
  const id = (idx >= 0 ? ids[idx + 1] : undefined) ?? rest[0] ?? null;
  return { id, left: rest.length };
}

/** Modal ma'lumoti; ko'rinmaydigan/yo'q tashrif → null. */
export async function loadVisitModal(ctx: RbacContext, id: string, queue: VisitQueue = {}): Promise<VisitModalData | null> {
  if (!isVisitId(id)) return null;
  try {
    const [v, files, history] = await Promise.all([getVisit(ctx, id), listVisitFiles(ctx, id), visitHistory(ctx, id)]);
    const household =
      v.householdId && v.householdSize > 1
        ? (await listVisits(ctx, parseListQuery(new URLSearchParams({ "filter[householdId]": v.householdId, size: "50", sort: "studentName" }), VISIT_LIST_OPTIONS), ALL_TIME())).items
        : [];
    const own = !!ctx.tutorId && v.tutorId === ctx.tutorId;
    const lockedBy = await lockedPeriodOf(new Date(v.visitedAt));
    const canReview = hasPermission(ctx, "visits.review");
    const canDecide = canReview && !own && !lockedBy;
    const next = canReview ? await nextPending(ctx, queue, v.id) : { id: null, left: 0 };
    return { v, files, household, history, lockedBy, own, canDecide, canReview, nextId: next.id, pendingLeft: next.left };
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  }
}

/**
 * D-127: modal havolalari — yopish, "keyingi", tablar ("Tafsilot" | "Akt"). Tab parametri sahifaga bog'liq: tyutor sahifasi `view`
 * (`?visit=<id>&view=act`), `/visits` ro'yxati `mview` (u yerda `view` — ro'yxat ko'rinishi).
 */
export function visitModalLinks(path: string, sp: SearchParams, nextId: string | null, param: "view" | "mview" = "view") {
  const raw = sp[param];
  const value: "info" | "act" = (Array.isArray(raw) ? raw[0] : raw) === "act" ? "act" : "info";
  return {
    closeHref: hrefWith(path, sp, { visit: undefined, [param]: undefined }),
    nextHref: nextId ? hrefWith(path, sp, { visit: nextId, [param]: undefined }) : null,
    tabs: { value, infoHref: hrefWith(path, sp, { [param]: undefined }), actHref: hrefWith(path, sp, { [param]: "act" }) },
  };
}

/** D-127: modal "Akt" tabi ochiq bo'lsa — akt hujjati (aks holda yuklanmaydi: audit va geokoder faqat ko'rilganda). */
export async function loadModalAct(ctx: RbacContext, data: VisitModalData | null, tab: "info" | "act"): Promise<ActDocData | null> {
  return data && tab === "act" ? loadActDocument(ctx, data.v.id) : null;
}
