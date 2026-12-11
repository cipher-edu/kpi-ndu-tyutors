import type { Metadata } from "next";
import { hasPermission, requirePageUser } from "@/server/auth";
import { isTutorOnly } from "@/components/tutors/data.server";
import { one, oneOf, type SearchParams } from "@/components/tutors/list";
import { fetchTutorStudentVisits, fetchVisits, type VisitView } from "@/components/visits/data.server";
import { VisitsView } from "@/components/visits/VisitsView";
import { loadModalAct, loadVisitModal } from "@/components/visits/visitModal.server";
import { OfflineQueuePanel } from "@/components/visits/offline/OfflineQueuePanel";

export const metadata: Metadata = { title: "Tashriflar" };
export const dynamic = "force-dynamic";

/**
 * `/visits` (people-visits): `?view=by-tutor|all`, drawer `?tutor=<id>&show=all|visited|not_visited`. Manba — ERP `visits` + tyutor biriktirishi (B3 servislari).
 * Tyutor — faqat o'z tashriflari (scope `self`), bitta ko'rinish.
 */
export default async function VisitsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePageUser("visits.read", "/visits");
  const sp = await searchParams;
  const tutorMode = isTutorOnly(ctx);
  // Tyutor: "Tashriflarim" (all) | "Talabalarim" (students, o'z talabalari). Boshqalar: by-tutor | all; drawer `?tutor=<id>&show=`.
  const view: VisitView = tutorMode ? (oneOf(sp, "view", ["all", "students"] as const) ?? "all") : (oneOf(sp, "view", ["by-tutor", "all"] as const) ?? "by-tutor");
  const studentsOf = tutorMode ? (view === "students" ? ctx.tutorId : null) : (one(sp, "tutor") ?? null);
  const [res, st] = await Promise.all([fetchVisits(ctx, sp, { view }), studentsOf ? fetchTutorStudentVisits(ctx, studentsOf, sp) : null]);
  // D-124: tashrif modali (`?visit=<id>`) — sahifadan chiqmasdan.
  const visitId = one(sp, "visit");
  const modal = visitId ? await loadVisitModal(ctx, visitId, res.ok ? res.data.queue : {}) : null;
  // D-127: modal "Akt" tabi — `?mview=act` (`view` bu sahifada ro'yxat ko'rinishi).
  const modalAct = await loadModalAct(ctx, modal, one(sp, "mview") === "act" ? "act" : "info");
  return <VisitsView res={res} students={st && st.ok ? st.data : null} sp={sp} path="/visits" tutorMode={tutorMode} canCreate={hasPermission(ctx, "visits.create") && !!ctx.tutorId} modal={modal} modalAct={modalAct} offlineSlot={tutorMode && ctx.tutorId ? <OfflineQueuePanel userId={ctx.userId} /> : null} />;
}
