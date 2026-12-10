import { Alert, Badge, ButtonLink, Card, EmptyState, formatNumber, formatPercent, LinkTabs, PageHeader, StatCard, StatGrid } from "@/components/ui";
import type { Loaded } from "@/components/dashboard/load.server";
import { DataMeta } from "@/components/dashboard/PageBits";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { LoadError } from "@/components/tutors/LoadError";
import { Pagination } from "@/components/tutors/Pagination";
import { FilterBar, type FilterField } from "@/components/tutors/UrlControls";
import type { ApplicationsResult } from "./data.server";
import { ApplicationDrawer, ApplicationsTable, AppsByTutorTable } from "./ApplicationsTables";
import { STATUS_LABEL } from "./status";

/*
 * `/applications` mazmuni (P6). FAQAT real `social_applications` (D-62): bazada ariza yo'q → "Sinxronlanmagan" holati (soxta 0 emas),
 * tokensiz tyutorlar `—`; manba qamrovi sarlavhada ("Manba: n/N tyutor (HEMIS tokeni bor)").
 */

const STATUS_OPTIONS = (["submitted", "in_review", "approved", "rejected", "draft"] as const).map((s) => ({ value: s, label: STATUS_LABEL[s].label }));

export function ApplicationsView({ res, sp, path }: { res: Loaded<ApplicationsResult>; sp: SearchParams; path: string }) {
  if (!res.ok) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Arizalar monitoringi" />
        <LoadError error={res.error} retryHref={hrefWith(path, sp, {})} />
      </div>
    );
  }
  const d = res.data;
  const s = d.summary;
  const title = d.tutorMode ? "Arizalarim" : "Arizalar monitoringi";
  const locked = d.faculties.find((f) => f.id === d.lockedFacultyId);
  const notSynced = s.synced === 0;
  const sourceBadge = d.tutorMode ? null : (
    <Badge tone={s.tutors.withToken === 0 ? "warning" : "neutral"} size="sm" title="Arizalar HEMIS'dan tyutor tokeni orqali yuklanadi; tokeni yo'q tyutorlar bo'yicha ma'lumot yo'q">
      {`Manba: ${formatNumber(s.tutors.withToken)}/${formatNumber(s.tutors.total)} tyutor (HEMIS tokeni bor)`}
    </Badge>
  );

  const header = (
    <PageHeader
      title={title}
      description="Talabalar ijtimoiy faollik arizalari va ularning baholanishi. Tasdiqlash va rad etish HEMIS'da bajariladi."
      meta={<DataMeta asOf={s.lastSyncedAt}>{sourceBadge}</DataMeta>}
      tabs={
        d.tutorMode ? undefined : (
          <LinkTabs
            aria-label="Arizalar ko'rinishi"
            value={d.view}
            items={[
              { id: "by-tutor", label: "Tyutorlar kesimida", href: hrefWith(path, {}, {}) },
              { id: "all", label: "Barcha arizalar", href: hrefWith(path, {}, { view: "all" }) },
            ]}
          />
        )
      }
    />
  );

  // Tyutor: tokeni yo'q → aniq holat va harakat (spec P6 §5).
  if (d.tutorMode && d.tutorToken === false && notSynced) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <EmptyState
            icon="lock"
            title="Sozlanmagan: HEMIS tyutor tokeni yo'q"
            description="Arizalaringizni ko'rish uchun HEMIS login/parol bilan bir marta kiring — shundan keyin arizalar tungi sinxronda yuklanadi."
            action={
              <ButtonLink href="/login?next=/applications" size="sm" variant="primary" iconLeft="logIn">
                Login/parol bilan kirish
              </ButtonLink>
            }
          />
        </Card>
      </div>
    );
  }

  // Bazada umuman ariza yo'q (filtrsiz) → "Sinxronlanmagan", 0 kartalar ko'rsatilmaydi.
  if (notSynced) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <EmptyState
            icon="refresh"
            title="Sinxronlanmagan: ijtimoiy faollik arizalari hali yuklanmagan"
            description={
              s.tutors.withToken === 0
                ? `Arizalar HEMIS'dan tyutor tokenlari orqali (tungi yuklash) olinadi. Hozir ${formatNumber(s.tutors.total)} ta tyutordan birortasida HEMIS tokeni yo'q — tyutorlar ERP'ga HEMIS login/paroli bilan bir marta kirishi kerak.`
                : `${formatNumber(s.tutors.withToken)} ta tyutorda HEMIS tokeni bor, lekin arizalar hali yuklanmagan (tungi sinxron ishlamagan).`
            }
            action={
              d.canSync ? (
                <ButtonLink href="/settings/sync" size="sm" variant="secondary" iconLeft="refresh">
                  Sinxronlash holati
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      </div>
    );
  }

  const fields: FilterField[] = [
    ...(d.tutorMode ? [] : [{ key: "faculty", label: "Fakultet", options: d.faculties.map((f) => ({ value: f.id, label: f.name })), lockedLabel: locked?.name }]),
    ...(d.view === "all" ? [{ key: "status", label: "Holat", options: STATUS_OPTIONS }] : []),
    ...(d.view === "all" && d.directions.length ? [{ key: "direction", label: "Yo'nalish", options: d.directions.map((x) => ({ value: x, label: x })) }] : []),
  ];
  const paged = d.view === "by-tutor" ? d.byTutor : d.all;
  const tutorFilter = d.view === "all" && !d.tutorMode && typeof sp.tutor === "string" ? (d.all?.items[0]?.tutorName ?? "tanlangan tyutor") : null;

  return (
    <div className="flex flex-col gap-6">
      {header}

      <StatGrid>
        <StatCard
          label="Biriktirilgan talabalar"
          value={s.assignedStudents == null ? "—" : formatNumber(s.assignedStudents)}
          unit={d.tutorMode ? undefined : "tokeni bor tyutorlarda"}
          icon="users"
          tone="neutral"
        />
        <StatCard
          label="Ariza yuborgan talabalar"
          value={formatNumber(s.studentsWithApps)}
          unit={s.assignedStudents ? formatPercent(Math.round((s.studentsWithApps / s.assignedStudents) * 1000) / 10) : undefined}
          icon="userCheck"
        />
        <StatCard label="Yuborilgan arizalar" value={formatNumber(s.submitted)} unit={`${formatNumber(s.approved)} tasdiqlangan · ${formatNumber(s.rejected)} rad`} icon="fileText" tone="info" href={hrefWith(path, {}, { view: "all" })} />
        <StatCard label="Baholangan" value={s.evaluatedPct == null ? "—" : formatPercent(s.evaluatedPct)} unit={`${formatNumber(s.evaluated)} / ${formatNumber(s.submitted)}`} icon="checkCircle" tone="success" />
        <StatCard
          label="Kutilayotgan > 7 kun"
          value={formatNumber(s.pendingOver7)}
          unit={`jami kutilmoqda: ${formatNumber(s.pending)}`}
          icon="alert"
          tone={s.pendingOver7 ? "danger" : "neutral"}
          href={hrefWith(path, {}, { view: "all", status: undefined, waitGt: "7", sort: "-waitDays" })}
        />
      </StatGrid>

      {s.byDirection.length ? (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-fg">Yo&apos;nalishlar bo&apos;yicha arizalar</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {s.byDirection.slice(0, 12).map((x) => (
              <li key={x.code} className="flex items-center justify-between gap-3 text-sm">
                <a className="truncate text-fg hover:underline" href={hrefWith(path, {}, { view: "all", direction: x.code === "—" ? undefined : x.code })}>
                  {x.code === "—" ? "Yo'nalish ko'rsatilmagan" : x.code}
                </a>
                <span className="te-num shrink-0 text-muted">{`${formatNumber(x.submitted)} yuborilgan · ${formatNumber(x.approved)} tasdiqlangan`}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {d.tutorMode && d.tutorToken === false ? (
        <Alert tone="warning" title="HEMIS tokeningiz yo'q">
          Ro&apos;yxat oxirgi yuklangan holat bo&apos;yicha. Yangilanishi uchun HEMIS login/parol bilan bir marta kiring.
        </Alert>
      ) : null}
      {tutorFilter ? (
        <Alert tone="info" action={<ButtonLink href={hrefWith(path, sp, { tutor: undefined, page: undefined })} size="sm" variant="secondary">Filtrni olib tashlash</ButtonLink>}>
          {`Tyutor: ${tutorFilter}`}
        </Alert>
      ) : null}
      {typeof sp.waitGt === "string" ? <Alert tone="warning">{`Faqat ${sp.waitGt} kundan ortiq baholanmay kutayotgan arizalar.`}</Alert> : null}

      <div className="flex flex-wrap items-end justify-between gap-2">
        <FilterBar idBase="applications" search={{ placeholder: d.view === "by-tutor" ? "Tyutor F.I.O." : "Talaba F.I.O." }} fields={fields} />
        {d.view === "by-tutor" ? (
          <ButtonLink href={hrefWith(path, sp, { data: d.onlyWithData ? "all" : undefined, page: undefined })} size="sm" variant="ghost" iconLeft="filter">
            {d.onlyWithData ? "Tokensiz tyutorlarni ham ko'rsatish" : "Faqat ma'lumoti bor tyutorlar"}
          </ButtonLink>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        {d.view === "by-tutor" && d.byTutor ? (
          <AppsByTutorTable rows={d.byTutor.items} sort={d.sort} filtered={d.filtered} />
        ) : d.all ? (
          <ApplicationsTable rows={d.all.items} sort={d.sort} filtered={d.filtered} showTutor={!d.tutorMode} />
        ) : null}
        {paged && paged.total > 0 ? <Pagination path={path} sp={sp} page={paged.page} size={paged.size} total={paged.total} /> : null}
      </div>

      <ApplicationDrawer app={d.detail} canAct={d.tutorMode} hemisPortalUrl={d.hemisPortalUrl} />
    </div>
  );
}
