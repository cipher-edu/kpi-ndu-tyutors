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
import { BulkReviewBar } from "./ReviewControls";
import { reviewVisitsAction } from "@/app/(app)/visits/actions";
import { VisitModal } from "./VisitModal";
import { visitModalLinks, type VisitModalData } from "./visitModal.server";
import type { ActDocData } from "./act.server";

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
  modal = null,
  modalAct = null,
  offlineSlot = null,
}: {
  res: Loaded<VisitsResult>;
  /** Tyutor talabalari kesimi: admin — drawer (`?tutor=`), tyutor — "Talabalarim" ko'rinishi. */
  students: StudentVisitsPanelData | null;
  sp: SearchParams;
  path: string;
  tutorMode: boolean;
  /** `visits.create` (tyutor): "Tashrif qo'shish" tugmasi (I-QZ04). */
  canCreate?: boolean;
  /** D-124: `?visit=<id>` tashrif modali. */
  modal?: VisitModalData | null;
  /** D-127: modal "Akt" tabi (`?mview=act`) ochiq bo'lsa — akt hujjati. */
  modalAct?: ActDocData | null;
  /** D-126: tyutor — internetsiz navbat paneli (klient). */
  offlineSlot?: React.ReactNode;
}) {
  const title = tutorMode ? "Tashriflarim" : "Tashriflar";
  const modalLinks = visitModalLinks(path, sp, modal?.nextId ?? null, "mview");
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
  const listView = d.view === "all";
  const quarterField: FilterField = { key: "quarter", label: "Chorak", options: d.quarters.map((q) => ({ value: q.id, label: q.name })) };
  const categoryField: FilterField = { key: "category", label: "Kategoriya", options: d.categories.map((c) => ({ value: c.id, label: c.name })) };
  const fields: FilterField[] = tutorMode
    ? [PERIOD_FIELD, ...(listView ? [quarterField, categoryField] : [])]
    : [
        PERIOD_FIELD,
        { key: "faculty", label: "Fakultet", options: d.faculties.map((f) => ({ value: f.id, label: f.name })), lockedLabel: locked?.name },
        ...(listView ? [{ key: "tid", label: "Tyutor", options: d.tutors.map((t) => ({ value: t.id, label: t.name })) }, quarterField, categoryField] : []),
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
            <span className="flex flex-wrap gap-2">
              <ButtonLink href="/visits/route" variant="secondary" size="sm" iconLeft="mapPin">
                Bugungi marshrut
              </ButtonLink>
              <ButtonLink href="/visits/install" variant="ghost" size="sm" iconLeft="download">
                Telefonga o&apos;rnatish
              </ButtonLink>
              <ButtonLink href="/visits/new" variant="primary" size="sm" iconLeft="plus">
                Tashrif qo&apos;shish
              </ButtonLink>
            </span>
          ) : undefined
        }
        tabs={tabs}
      />
      {offlineSlot}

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
        <StatCard
          label="Ko'rib chiqish kerak"
          value={formatNumber(d.statusCounts.pending)}
          unit={d.statusCounts.all ? `${formatNumber(d.statusCounts.approved)} qabul · ${formatNumber(d.statusCounts.rejected)} rad` : undefined}
          icon="clipboardCheck"
          tone={d.statusCounts.pending ? "warning" : "neutral"}
          href={hrefWith(path, {}, { view: "all", status: "pending" })}
        />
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

      {listView ? (
        <LinkTabs
          aria-label="Tasdiqlash holati"
          value={d.status}
          items={[
            { id: "all", label: `Hammasi (${formatNumber(d.statusCounts.all)})`, href: hrefWith(path, sp, { status: undefined, page: undefined }) },
            { id: "pending", label: `Ko'rib chiqish kerak (${formatNumber(d.statusCounts.pending)})`, href: hrefWith(path, sp, { status: "pending", page: undefined }) },
            { id: "approved", label: `Qabul qilingan (${formatNumber(d.statusCounts.approved)})`, href: hrefWith(path, sp, { status: "approved", page: undefined }) },
            { id: "rejected", label: `Rad etilgan (${formatNumber(d.statusCounts.rejected)})`, href: hrefWith(path, sp, { status: "rejected", page: undefined }) },
          ]}
        />
      ) : null}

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
          <>
            {d.canReview && !tutorMode && d.all.items.some((v) => !(v.review.status === "approved" && v.review.human)) ? <BulkReviewBar action={reviewVisitsAction} /> : null}
            <VisitsTable rows={d.all.items} sort={d.sort} filtered={d.filtered || d.status !== "all"} showTutor={!tutorMode} canCreate={canCreate} selectable={d.canReview && !tutorMode} acts={d.acts} />
          </>
        ) : null}
        {paged && paged.total > 0 ? <Pagination path={path} sp={sp} page={paged.page} size={paged.size} total={paged.total} /> : null}
      </div>

      {tutorMode ? null : <TutorStudentsDrawer data={students} />}
      {modal ? <VisitModal data={modal} closeHref={modalLinks.closeHref} nextHref={modalLinks.nextHref} tabs={modalLinks.tabs} act={modalAct} /> : null}
    </div>
  );
}
