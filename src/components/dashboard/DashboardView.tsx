import { LinkTabs, PageHeader } from "@/components/ui";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { LoadError } from "@/components/tutors/LoadError";
import { FilterBar } from "@/components/tutors/UrlControls";
import type { DashboardFrame, DashboardTab } from "./data.server";
import type { Loaded } from "./load.server";
import { DataMeta } from "./PageBits";

export const TAB_LABEL: Record<DashboardTab, string> = {
  overview: "Umumiy",
  risk: "Risk",
  social: "Ijtimoiy",
  rating: "Reyting",
  "tutor-kpi": "Tyutor KPI",
};

/**
 * `/dashboard/[tab]` ramkasi (dashboard-monitoring §3.0): sarlavha + "Ma'lumot holati" + 5 tab + umumiy filtr (fakultet, kurs).
 * Tab mazmuni — `render(data)` (har tab o'z B3 servisidan, real ma'lumot).
 */
export function DashboardView<T>({
  tab,
  res,
  frame,
  sp,
  basePath,
  courses,
  render,
}: {
  tab: DashboardTab;
  res: Loaded<T>;
  frame: DashboardFrame;
  sp: SearchParams;
  basePath: string;
  courses: { value: string; label: string }[];
  render: (data: T) => React.ReactNode;
}) {
  const path = `${basePath}/${tab}`;
  // Filtrlar tablar orasida saqlanadi (UX §1.4) — tab havolasi joriy query bilan.
  const keep = { faculty: frame.filters.faculty, course: frame.filters.course };
  const tabs = (
    <LinkTabs
      aria-label="Boshqaruv paneli bo'limlari"
      value={tab}
      items={(Object.keys(TAB_LABEL) as DashboardTab[]).map((id) => ({ id, label: TAB_LABEL[id], href: hrefWith(`${basePath}/${id}`, {}, keep) }))}
    />
  );
  const locked = frame.faculties.find((f) => f.id === frame.lockedFacultyId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Boshqaruv paneli" description="Universitet bo'yicha talabalar va tyutorlar statistikasi — HEMIS ma'lumoti asosida." meta={<DataMeta asOf={res.ok ? res.asOf : null} />} tabs={tabs} />
      <FilterBar
        idBase="dash"
        fields={[
          { key: "faculty", label: "Fakultet", options: frame.faculties.map((f) => ({ value: f.id, label: f.name })), lockedLabel: locked?.name },
          ...(tab === "tutor-kpi" ? [] : [{ key: "course", label: "Kurs", options: courses }]),
        ]}
      />
      {res.ok ? render(res.data) : <LoadError error={res.error} retryHref={hrefWith(path, sp, {})} />}
    </div>
  );
}
