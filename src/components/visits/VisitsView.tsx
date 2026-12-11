import { ButtonLink, EmptyState, formatNumber, formatPercent, LinkTabs, PageHeader, StatCard, StatGrid } from "@/components/ui";
import type { Loaded } from "@/components/dashboard/load.server";
import { reasonText } from "@/components/dashboard/NotSynced";
import { DataMeta } from "@/components/dashboard/PageBits";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { LoadError } from "@/components/tutors/LoadError";
import { Pagination } from "@/components/tutors/Pagination";
import { FilterBar, type FilterField } from "@/components/tutors/UrlControls";
import type { StudentVisitsPanelData, VisitsResult } from "./data.server";
import { StudentVisitsPanel, TutorStudentsDrawer } from "./StudentVisits";
import { VisitsByTutorTable, VisitsTable } from "./VisitsTables";

const PERIOD_FIELD: FilterField = {
  key: "period",
  label: "Davr",
  options: [
    { value: "30", label: "Oxirgi 30 kun" },
    { value: "90", label: "Oxirgi 90 kun" },
  ],
};

/** `/visits` mazmuni (people-visits). Tyutor — "Tashriflarim": bitta ko'rinish, faqat o'ziniki. Standart davr — o'quv yili boshidan. */
export function VisitsView({
  res,
  students,
  sp,
  path,
  tutorMode,
  canCreate = false,
}: {
  res: Loaded<VisitsResult>;
  /** Tyutor talabalari kesimi: admin — drawer (`?tutor=`), tyutor — "Talabalarim" ko'rinishi. */
  students: StudentVisitsPanelData | null;
  sp: SearchParams;
  path: string;
  tutorMode: boolean;
  /** `visits.create` (tyutor): "Tashrif qo'shish" tugmasi (I-QZ04). */
  canCreate?: boolean;
}) {
  const title = tutorMode ? "Tashriflarim" : "Tashriflar";
  if (!res.ok) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={title} />
        <LoadError error={res.error} retryHref={hrefWith(path, sp, {})} />
      </div>
    );
  }
  const d = res.data;
  const locked = d.faculties.find((f) => f.id === d.lockedFacultyId);
  const tabs = tutorMode ? (
    <LinkTabs
      aria-label="Tashriflar ko'rinishi"
      value={d.view === "students" ? "students" : "all"}
      items={[
        { id: "all", label: "Tashriflarim", href: hrefWith(path, {}, { view: undefined }) },
        { id: "students", label: "Talabalarim", href: hrefWith(path, {}, { view: "students" }) },
      ]}
    />
  ) : (
    <LinkTabs
      aria-label="Tashriflar ko'rinishi"
      value={d.view}
      items={[
        { id: "by-tutor", label: "Tyutorlar kesimida", href: hrefWith(path, {}, { view: undefined }) },
        { id: "all", label: "Barcha tashriflar", href: hrefWith(path, {}, { view: "all" }) },
      ]}
    />
  );
  const fields: FilterField[] = tutorMode
    ? [PERIOD_FIELD]
    : [
        PERIOD_FIELD,
        { key: "faculty", label: "Fakultet", options: d.faculties.map((f) => ({ value: f.id, label: f.name })), lockedLabel: locked?.name },
        ...(d.view === "by-tutor"
          ? [
              {
                key: "coverage",
                label: "Qamrov",
                options: [
                  { value: "green", label: "Yashil (≥ 80%)" },
                  { value: "yellow", label: "Sariq (50–79%)" },
                  { value: "red", label: "Qizil (< 50%)" },
                ],
              },
            ]
          : []),
      ];
  const paged = d.view === "by-tutor" ? d.byTutor : d.all;
  const cov = d.summary.coverage;
  const covTone = cov.value?.pct == null ? "neutral" : cov.value.pct >= 80 ? "success" : cov.value.pct >= 50 ? "warning" : "danger";
  const ns = cov.reason ? <span className="text-xs font-normal">{`sinxronlanmagan: ${reasonText(cov.reason)}`}</span> : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description="Uyga, TTJ va ijaraga tashriflar, qamrov va tashrif etilmagan talabalar (ERP yozuvlari)." meta={<DataMeta asOf={res.asOf} />}
        actions={
          canCreate ? (
            <ButtonLink href="/visits/new" variant="primary" size="sm" iconLeft="plus">
              Tashrif qo&apos;shish
            </ButtonLink>
          ) : undefined
        }
        tabs={tabs}
      />

      <StatGrid>
        <StatCard label="Jami tashriflar" value={formatNumber(d.summary.visits)} unit={d.periodSelected ? "tanlangan davrda" : "o'quv yili boshidan"} icon="mapPin" />
        <StatCard
          label="Qamrov"
          value={cov.value ? formatPercent(cov.value.pct) : "—"}
          unit={ns ?? `${formatNumber(cov.value!.visited)} / ${formatNumber(cov.value!.assigned)}`}
          icon="checkCircle"
          tone={covTone}
        />
        <StatCard label="Tashrif etilmagan talabalar" value={cov.value ? formatNumber(cov.value.notVisited) : "—"} unit={ns} icon="users" tone={cov.value ? "warning" : "neutral"} href={tutorMode && cov.value ? hrefWith(path, {}, { view: "students", show: "not_visited" }) : undefined} />
        {tutorMode ? null : (
          <StatCard
            label="Qizil zonadagi tyutorlar"
            value={d.summary.redTutors == null ? "—" : formatNumber(d.summary.redTutors)}
            unit={d.summary.redTutors == null ? ns : "qamrov < 50%"}
            icon="alert"
            tone={d.summary.redTutors ? "danger" : "neutral"}
            href={d.summary.redTutors == null ? undefined : hrefWith(path, {}, { coverage: "red" })}
          />
        )}
      </StatGrid>

      <FilterBar idBase="visits" search={tutorMode || d.view === "all" ? undefined : { placeholder: "Tyutor F.I.O." }} fields={fields} />

      <div className="flex flex-col gap-2">
        {d.view === "students" ? (
          students ? (
            <StudentVisitsPanel data={students} />
          ) : (
            <EmptyState compact title="Talabalar ro'yxati mavjud emas" description="Tyutor profili topilmadi yoki talabalar biriktirilmagan (HEMIS biriktirishi sinxronlanmagan)." />
          )
        ) : d.view === "by-tutor" && d.byTutor ? (
          <VisitsByTutorTable rows={d.byTutor.items} sort={d.sort} filtered={d.filtered} activeTutorId={typeof sp.tutor === "string" ? sp.tutor : undefined} />
        ) : d.all ? (
          <VisitsTable rows={d.all.items} sort={d.sort} filtered={d.filtered} showTutor={!tutorMode} canCreate={canCreate} />
        ) : null}
        {paged && paged.total > 0 ? <Pagination path={path} sp={sp} page={paged.page} size={paged.size} total={paged.total} /> : null}
      </div>

      {tutorMode ? null : <TutorStudentsDrawer data={students} />}
    </div>
  );
}
