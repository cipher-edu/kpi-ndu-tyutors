"use client";

import Link from "next/link";
import { Alert, ButtonLink, Drawer, EmptyState, formatDate, formatDateTime, formatNumber, formatRelative, formatScore, StatusPill, Table, type Column, type SortState } from "@/components/ui";
import type { ApplicationDto, AppsByTutorRow, AppStatus } from "@/server/applications";
import { Meter } from "@/components/dashboard/charts";
import { STATUS_LABEL } from "./status";
import { useUrlUpdate } from "@/components/tutors/UrlControls";

/*
 * Arizalar monitoringi jadvallari (P6). Ma'lumot — B3 DTO'lari (real `social_applications`). ID ustunlari yo'q (D-66).
 * Drawer `?app=<id>` (ariza tafsiloti). Tokensiz tyutor kataklari `—` (soxta 0 emas, P6 qabul mezoni 1).
 */


const WAIT_DANGER = 7;
const toSortState = (s: string | null): SortState => (s ? { id: s.replace(/^-/, ""), dir: s.startsWith("-") ? "desc" : "asc" } : null);
const sortParam = (s: SortState) => (s ? `${s.dir === "desc" ? "-" : ""}${s.id}` : undefined);
const pendingOf = (s: AppStatus) => s === "submitted" || s === "in_review";

function NoSource() {
  return (
    <span className="text-subtle" title="Ma'lumot yo'q: tyutorning HEMIS tokeni yo'q (arizalar yuklanmagan)">
      —<span className="sr-only"> (HEMIS tokeni yo&apos;q)</span>
    </span>
  );
}

const num = (v: number | null) => (v == null ? <NoSource /> : formatNumber(v));

export function AppsByTutorTable({ rows, sort, filtered }: { rows: AppsByTutorRow[]; sort: string; filtered: boolean }) {
  const { update } = useUrlUpdate();
  const columns: Column<AppsByTutorRow>[] = [
    {
      id: "fullName",
      header: "Tyutor",
      sortable: true,
      sticky: "start",
      minWidth: 240,
      cell: (r) => (
        <span className="min-w-0">
          <span className="block truncate font-medium text-fg" title={r.fullName}>{r.fullName}</span>
          <span className="block truncate text-xs text-muted" title={r.facultyName ?? undefined}>{r.facultyName ?? "—"}</span>
        </span>
      ),
    },
    { id: "students", header: "Talabalar", sortable: true, align: "end", cell: (r) => formatNumber(r.students) },
    { id: "submitted", header: "Yuborilgan", sortable: true, align: "end", cell: (r) => num(r.submitted) },
    { id: "evaluated", header: "Baholangan", sortable: true, align: "end", cell: (r) => num(r.evaluated) },
    { id: "approved", header: "Tasdiqlangan", sortable: true, align: "end", cell: (r) => num(r.approved) },
    { id: "rejected", header: "Rad etilgan", sortable: true, align: "end", cell: (r) => num(r.rejected) },
    {
      id: "pending",
      header: "Kutilmoqda",
      sortable: true,
      align: "end",
      cell: (r) =>
        r.pending == null ? (
          <NoSource />
        ) : (
          <span className={r.pendingOver7 ? "font-medium text-danger-fg" : undefined} title={r.pendingOver7 ? `${r.pendingOver7} tasi ${WAIT_DANGER} kundan ortiq kutmoqda` : undefined}>
            {formatNumber(r.pending)}
            {r.pendingOver7 ? ` (${formatNumber(r.pendingOver7)} > ${WAIT_DANGER} kun)` : ""}
          </span>
        ),
    },
    {
      id: "evaluatedPct",
      header: "Baholash %",
      sortable: true,
      minWidth: 140,
      cell: (r) =>
        r.evaluatedPct == null ? (
          r.submitted == null ? <NoSource /> : <span className="text-subtle">—</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="te-num w-12 shrink-0 text-right">{`${formatNumber(r.evaluatedPct)}%`}</span>
            <Meter value={r.evaluatedPct} label={`${r.fullName}: baholash`} />
          </span>
        ),
    },
    { id: "medianWaitDays", header: "Median kutish (kun)", sortable: true, align: "end", cell: (r) => (r.medianWaitDays == null ? <span className="text-subtle">—</span> : formatNumber(r.medianWaitDays)) },
    {
      id: "synced",
      header: "Manba yangilangan",
      cell: (r) =>
        r.lastSyncedAt ? (
          <span className={Date.now() - new Date(r.lastSyncedAt).getTime() > 72 * 3600_000 ? "text-warning-fg" : undefined} title={formatDateTime(r.lastSyncedAt)}>
            {formatRelative(r.lastSyncedAt)}
          </span>
        ) : r.hasToken ? (
          <span className="text-subtle">Hali yuklanmagan</span>
        ) : (
          <span className="text-subtle">Token yo&apos;q</span>
        ),
    },
  ];
  return (
    <Table
      caption="Arizalar tyutorlar kesimida"
      columns={columns}
      rows={rows}
      getRowId={(r) => r.tutorId}
      sort={toSortState(sort)}
      onSortChange={(s) => update({ sort: sortParam(s) })}
      onRowClick={(r) => (r.submitted ? update({ view: "all", tutor: r.tutorId, sort: undefined }) : undefined)}
      stickyHeader
      empty={
        filtered ? (
          <EmptyState variant="no-results" compact onClearFilters={() => update({ q: undefined, faculty: undefined, status: undefined, direction: undefined, waitGt: undefined, data: undefined })} />
        ) : (
          <EmptyState compact title="Ma'lumoti bor tyutor yo'q" description="Hech bir tyutor bo'yicha arizalar yuklanmagan. Barcha tyutorlarni ko'rish uchun filtrni o'zgartiring." action={<button type="button" className="text-sm text-primary underline" onClick={() => update({ data: "all" })}>Barcha tyutorlarni ko&apos;rsatish</button>} />
        )
      }
    />
  );
}

export function ApplicationsTable({ rows, sort, filtered, showTutor }: { rows: ApplicationDto[]; sort: string; filtered: boolean; showTutor: boolean }) {
  const { update } = useUrlUpdate();
  const columns: Column<ApplicationDto>[] = [
    {
      id: "studentName",
      header: "Talaba",
      sortable: true,
      sticky: "start",
      minWidth: 220,
      cell: (a) => (
        <span className="min-w-0">
          <span className="block truncate font-medium text-fg" title={a.studentName ?? undefined}>{a.studentName ?? "Talaba bazada topilmadi"}</span>
          <span className="block truncate text-xs text-muted" title={a.groupName ?? undefined}>{a.groupName ?? "—"}</span>
        </span>
      ),
    },
    ...(showTutor ? [{ id: "tutorName", header: "Tyutor", truncate: true, cell: (a: ApplicationDto) => a.tutorName ?? "—" }] : []),
    { id: "direction", header: "Yo'nalish", truncate: true, cell: (a) => a.directionCode ?? "—" },
    { id: "submittedAt", header: "Yuborilgan sana", sortable: true, cell: (a) => (a.submittedAt ? <span className="te-num whitespace-nowrap">{formatDate(a.submittedAt)}</span> : <span className="text-subtle">Yuborilmagan</span>) },
    { id: "status", header: "Holat", sortable: true, cell: (a) => <StatusPill label={STATUS_LABEL[a.status].label} tone={STATUS_LABEL[a.status].tone} size="sm" /> },
    { id: "score", header: "Ball", sortable: true, align: "end", cell: (a) => (a.score == null ? <span className="text-subtle">—</span> : formatScore(a.score)) },
    {
      id: "waitDays",
      header: "Kutish (kun)",
      sortable: true,
      align: "end",
      cell: (a) => (a.waitDays == null ? <span className="text-subtle">—</span> : <span className={pendingOf(a.status) && a.waitDays > WAIT_DANGER ? "font-medium text-danger-fg" : undefined}>{formatNumber(a.waitDays)}</span>),
    },
  ];
  return (
    <Table
      caption="Arizalar"
      columns={columns}
      rows={rows}
      getRowId={(a) => a.id}
      sort={toSortState(sort)}
      onSortChange={(s) => update({ sort: sortParam(s) })}
      onRowClick={(a) => update({ app: a.id }, { keepPage: true })}
      stickyHeader
      empty={
        filtered ? (
          <EmptyState variant="no-results" compact onClearFilters={() => update({ q: undefined, status: undefined, direction: undefined, waitGt: undefined, tutor: undefined })} />
        ) : (
          <EmptyState compact title="Arizalar yo'q" description="Tanlangan doirada ijtimoiy faollik arizasi yuklanmagan." />
        )
      }
    />
  );
}

/** Ariza tafsiloti drawer (`?app=<id>`). Tasdiqlash/rad etish HEMIS'da (v1) — ERP faqat monitoring; amal tugmasi ruxsat bo'yicha. */
export function ApplicationDrawer({ app, canAct, hemisPortalUrl }: { app: ApplicationDto | null; canAct: boolean; hemisPortalUrl: string | null }) {
  const { update } = useUrlUpdate();
  const row = (k: string, v: React.ReactNode) => (
    <div className="grid grid-cols-[160px_1fr] gap-3 border-b border-line py-2 text-sm last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 text-fg">{v}</dd>
    </div>
  );
  const actionable = app ? pendingOf(app.status) : false;
  return (
    <Drawer
      open={app != null}
      onClose={() => update({ app: undefined }, { keepPage: true })}
      title="Ariza tafsiloti"
      description={app ? `${app.studentName ?? "Talaba"} · ${STATUS_LABEL[app.status].label}` : undefined}
      footer={
        app && actionable && canAct ? (
          hemisPortalUrl ? (
            <ButtonLink href={hemisPortalUrl} target="_blank" rel="noopener noreferrer" variant="primary" size="sm">
              HEMIS&apos;da baholash ↗
            </ButtonLink>
          ) : (
            <span className="text-xs text-muted">Sozlanmagan: HEMIS portal manzili (administrator)</span>
          )
        ) : undefined
      }
    >
      {app ? (
        <div className="flex flex-col gap-4">
          <dl>
            {row(
              "Talaba",
              app.studentId ? (
                <Link href={`/students/${app.studentId}`} className="font-medium hover:underline">
                  {app.studentName}
                </Link>
              ) : (
                "Talaba bazada topilmadi"
              ),
            )}
            {row("Guruh", app.groupName ?? "—")}
            {row("Tyutor", app.tutorName ?? "—")}
            {row("Fakultet", app.facultyName ?? "—")}
            {row("Yo'nalish", app.directionCode ?? "—")}
            {row("Holat", <StatusPill label={STATUS_LABEL[app.status].label} tone={STATUS_LABEL[app.status].tone} size="sm" />)}
            {row("HEMIS holati", <span className="te-num">{app.statusRaw}</span>)}
            {row("Yuborilgan", app.submittedAt ? formatDateTime(app.submittedAt) : "Yuborilmagan")}
            {row("Baholangan", app.evaluatedAt ? formatDateTime(app.evaluatedAt) : "Baholanmagan")}
            {row("Ball", app.score == null ? "—" : formatScore(app.score))}
            {row("Kutish", app.waitDays == null ? "—" : `${formatNumber(app.waitDays)} kun`)}
            {row("Manba yangilangan", app.syncedAt ? formatDateTime(app.syncedAt) : "—")}
          </dl>
          <Alert tone="info">
            {actionable
              ? canAct
                ? "Tasdiqlash va rad etish HEMIS'da bajariladi. Baholagach, natija keyingi sinxronda shu yerda ko'rinadi."
                : "Tasdiqlash va rad etish HEMIS'da talabaning tyutori tomonidan bajariladi. Bu sahifa — monitoring."
              : "Ariza holati HEMIS'dan olingan; o'zgartirish HEMIS'da bajariladi."}
          </Alert>
        </div>
      ) : null}
    </Drawer>
  );
}
