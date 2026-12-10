import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { fetchApplications } from "@/components/applications/data.server";
import { ApplicationsView } from "@/components/applications/ApplicationsView";
import type { SearchParams } from "@/components/tutors/list";

export const metadata: Metadata = { title: "Arizalar monitoringi" };
export const dynamic = "force-dynamic";

/**
 * `/applications` (P6): `?view=by-tutor|all&faculty&status&direction&tutor&q&waitGt&sort&page`, drawer `?app=<id>`.
 * Manba — lokal `social_applications` (HEMIS tyutor tokeni orqali tungi yuklash). Tyutor — "Arizalarim" (scope `self`).
 */
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePageUser("applications.read", "/applications");
  const sp = await searchParams;
  const res = await fetchApplications(ctx, sp);
  return <ApplicationsView res={res} sp={sp} path="/applications" />;
}
