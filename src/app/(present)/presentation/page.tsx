import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { presentationAccess } from "@/server/presentation/access";
import { getPresentation } from "@/server/presentation/service";
import { getOfficialSettings } from "@/server/reports/official-settings";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { load } from "@/components/dashboard/load.server";
import { formatDateTime } from "@/components/ui";
import { Deck } from "@/components/presentation/Deck";
import { PresentationFilters } from "@/components/presentation/Filters";
import { buildSlides } from "@/components/presentation/slides";
import { LoadError } from "@/components/tutors/LoadError";

export const metadata: Metadata = { title: "Taqdimot" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};
const FILTER_KEYS = ["year", "quarter", "faculty", "course", "gender", "compare"] as const;

/**
 * `/presentation` (D-132): rahbariyatga taqdimot — standart 16:9 slayd rejimi (1920×1080 kanvas), ikkinchi darajali "Hisobot", PDF, XLSX/CSV.
 * superadmin / rahbariyat / komissiya raisi — universitet; dekan — o'z fakulteti; boshqalar → 404.
 */
export default async function PresentationPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/presentation");
  if (presentationAccess(ctx.grants).kind === "none") notFound();
  const sp = await searchParams;
  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, one(sp, k) ?? null]));
  const [res, official] = await Promise.all([load(() => getPresentation(ctx, f), lastSync(PAGE_SOURCES.dashboard)), getOfficialSettings()]);
  if (!res.ok) return <LoadError error={res.error} retryHref="/presentation" />;
  const d = res.data;
  const exportQuery = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => !!e[1])).toString();
  const locked = d.lockedFacultyId ? (d.faculties.find((x) => x.id === d.lockedFacultyId)?.name ?? "—") : null;
  const isLeadership = ctx.grants.some((g) => g.role === "superadmin" || g.role === "leadership" || g.role === "dean");
  return (
    <Deck
      slides={buildSlides(d, { university: official.university, syncedAt: res.asOf ? formatDateTime(res.asOf) : null })}
      initialMode={one(sp, "mode") === "report" ? "report" : "slides"}
      initialSlide={Number(one(sp, "slide") ?? 1) || 1}
      exportQuery={exportQuery}
      backHref={isLeadership ? "/dashboard/leadership" : "/dashboard/overview"}
      meta={`Ma'lumot holati: ${res.asOf ? `oxirgi HEMIS sinxroni ${formatDateTime(res.asOf)}` : "sinxron vaqti noma'lum"} · hisoblangan ${formatDateTime(d.generatedAt)} (kesh 90 s)`}
      filters={
        <PresentationFilters
          years={d.years.map((y) => ({ value: y.key, label: y.name }))}
          year={d.year?.key ?? ""}
          quarters={d.quarters.map((q) => ({ value: q.id, label: q.name }))}
          quarter={d.quarter?.id ?? ""}
          faculties={d.faculties.map((x) => ({ value: x.id, label: x.name }))}
          faculty={d.selectedFacultyId ?? ""}
          lockedFaculty={locked}
          courses={d.courseOptions.map((x) => ({ value: x.id, label: x.name }))}
          course={d.course ?? ""}
          genders={d.genderOptions.map((x) => ({ value: x.id, label: x.name }))}
          gender={d.gender ?? ""}
          compare={d.compare ? [d.compare[0].id, d.compare[1].id] : null}
        />
      }
    />
  );
}
