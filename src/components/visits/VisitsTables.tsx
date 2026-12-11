"use client";

import Link from "next/link";
import { Badge, ButtonLink, EmptyState, formatDateTime, formatNumber, StatusPill, Table, type Column, type SortState } from "@/components/ui";
import type { VisitDto, VisitsByTutorRow } from "@/server/visits";
import { Coverage } from "@/components/tutors/bits";
import { useUrlUpdate } from "@/components/tutors/UrlControls";
import { Meter } from "@/components/dashboard/charts";
import { zoneOf, ZONE_DEFAULTS } from "@/components/ui/zone";
import { KIND_LABEL } from "./StudentVisits";
import { REVIEW_FLAG_LABEL, REVIEW_STATUS_LABEL, REVIEW_STATUS_TONE } from "./labels";
import { BULK_FORM_ID, SelectAllBox } from "./ReviewControls";
import { useVisitModal } from "./VisitModalShell";
import { ActLinkCell } from "./ActLinkCell";

/*
 * Tashriflar jadvallari (people-visits). Ma'lumot — B3 DTO'lari (`VisitDto`, `VisitsByTutorRow`), real ERP `visits`.
 * Drawer holati URL'da: `?tutor=<id>&show=all|visited|not_visited` (UX §1.4) — "orqaga" ishlaydi. Qator → "Hammasi";
 * "Tashrif etilgan" / "Etilmagan" katagi → aynan shu filtr (oldin har doim faqat etilmaganlar ro'yxati ochilardi). ID ustunlari ko'rsatilmaydi (D-66d).
 */

const PUSH_LABEL: Record<string, string> = { pending: "Navbatda", sent: "Yuborildi", failed: "Xato", skipped: "O'tkazildi" };

const toSortState = (s: string | null): SortState => (s ? { id: s.replace(/^-/, ""), dir: s.startsWith("-") ? "desc" : "asc" } : null);
const sortParam = (s: SortState) => (s ? `${s.dir === "desc" ? "-" : ""}${s.id}` : undefined);

function zoneOrUndef(v: number): "good" | "warn" | "bad" | undefined {
  const z = zoneOf(v, ZONE_DEFAULTS.visitCoverage);
  return z === "none" ? undefined : z;
}

/** Jadval katagidagi tugma: qator bosilishidan ajratiladi (aniq filtr bilan drawer ochadi). */
function CellLink({ children, onClick, label, className }: { children: React.ReactNode; onClick: () => void; label: string; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`te-num rounded px-1 underline-offset-2 hover:underline focus-visible:outline-2 ${className ?? "text-fg"}`}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {children}
    </button>
  );
}

export function VisitsByTutorTable({ rows, sort, filtered, activeTutorId }: { rows: VisitsByTutorRow[]; sort: string | null; filtered: boolean; activeTutorId?: string }) {
  const { update } = useUrlUpdate();
  const open = (r: VisitsByTutorRow, show?: "visited" | "not_visited") => update({ tutor: r.tutorId, show }, { keepPage: true });
  const columns: Column<VisitsByTutorRow>[] = [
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
    { id: "students", header: "Biriktirilgan talabalar", sortable: true, align: "end", cell: (r) => (r.students ? formatNumber(r.students) : <span className="text-subtle" title="Tyutorga talaba biriktirilmagan">Biriktirilmagan</span>) },
    { id: "visits", header: "Tashriflar", sortable: true, align: "end", cell: (r) => formatNumber(r.visits) },
    {
      id: "visitedStudents",
      header: "Tashrif etilgan",
      sortable: true,
      align: "end",
      cell: (r) => (r.students ? <CellLink label={`${r.fullName}: tashrif etilgan talabalar`} onClick={() => open(r, "visited")}>{formatNumber(r.visitedStudents)}</CellLink> : formatNumber(r.visitedStudents)),
    },
    {
      id: "notVisited",
      header: "Etilmagan",
      sortable: true,
      align: "end",
      cell: (r) =>
        r.notVisited ? (
          <CellLink label={`${r.fullName}: tashrif etilmagan talabalar`} onClick={() => open(r, "not_visited")} className="font-medium text-danger-fg">
            {`${formatNumber(r.notVisited)} ▸`}
          </CellLink>
        ) : (
          "0"
        ),
    },
    {
      id: "coveragePct",
      header: "Qamrov",
      sortable: true,
      minWidth: 150,
      cell: (r) =>
        r.coveragePct == null ? (
          <span className="text-subtle" title="Sinxronlanmagan: tyutorga talaba biriktirilmagan">—</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-right">
              <Coverage value={r.coveragePct} />
            </span>
            <Meter value={r.coveragePct} label={`${r.fullName}: qamrov`} zone={zoneOrUndef(r.coveragePct)} />
          </span>
        ),
    },
  ];
  return (
    <Table
      caption="Tashriflar tyutorlar kesimida"
      columns={columns}
      rows={rows}
      getRowId={(r) => r.tutorId}
      sort={toSortState(sort)}
      activeRowId={activeTutorId}
      onSortChange={(s) => update({ sort: sortParam(s) })}
      onRowClick={(r) => (r.students ? open(r) : undefined)}
      stickyHeader
      empty={filtered ? <EmptyState variant="no-results" compact onClearFilters={() => update({ q: undefined, faculty: undefined, coverage: undefined, period: undefined })} /> : <EmptyState compact title="Tyutorlar topilmadi" />}
    />
  );
}

export function VisitsTable({
  rows,
  sort,
  filtered,
  showTutor = true,
  caption = "Barcha tashriflar",
  canCreate = false,
  selectable = false,
  acts = {},
}: {
  rows: VisitDto[];
  sort: string | null;
  filtered: boolean;
  showTutor?: boolean;
  caption?: string;
  /** Tyutor (`visits.create`): bo'sh holatda "Tashrif qo'shish" amali. */
  canCreate?: boolean;
  /** D-120: ommaviy qabul uchun belgilash ustuni (`form="visits-bulk"`). */
  selectable?: boolean;
  /** D-127: qabul qilingan tashrif id → akt raqami ("Hujjat" ustuni). */
  acts?: Record<string, string>;
}) {
  const { update } = useUrlUpdate();
  // D-124: qator / sana / "Batafsil" → tashrif modali (`?visit=<id>`), sahifadan chiqmasdan.
  const modal = useVisitModal();
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const openLink = (e: React.MouseEvent) => {
    e.stopPropagation();
    modal.mark();
  };
  const pushColumn: Column<VisitDto> = {
    id: "push",
    header: "HEMIS'ga yuborish",
    cell: (v) =>
      v.hemisPushStatus ? <StatusPill label={PUSH_LABEL[v.hemisPushStatus] ?? v.hemisPushStatus} tone={v.hemisPushStatus === "sent" ? "success" : v.hemisPushStatus === "failed" ? "danger" : "neutral"} size="sm" /> : "—",
  };
  const selectColumn: Column<VisitDto> = {
    id: "select",
    header: <SelectAllBox label="Hammasini belgilash" />,
    cell: (v) =>
      v.review.status === "approved" && v.review.human ? null : (
        <input type="checkbox" name="ids" value={v.id} form={BULK_FORM_ID} aria-label={`Belgilash: ${v.studentName}`} onClick={(e) => e.stopPropagation()} />
      ),
  };
  const reviewColumn: Column<VisitDto> = {
    id: "review",
    header: "Holat",
    minWidth: 150,
    cell: (v) => (
      <span className="flex flex-col items-start gap-0.5">
        <StatusPill label={REVIEW_STATUS_LABEL[v.review.status] ?? v.review.status} tone={REVIEW_STATUS_TONE[v.review.status] ?? "neutral"} size="sm" />
        {v.review.status === "approved" && v.review.auto ? <span className="text-2xs text-subtle">avto-qabul</span> : null}
        {v.review.status === "rejected" && v.review.note ? (
          <span className="max-w-56 truncate text-2xs text-danger-fg" title={v.review.note}>
            {v.review.note}
          </span>
        ) : null}
        {v.review.status === "pending" && v.review.flags.length ? (
          <span className="max-w-56 truncate text-2xs text-muted" title={v.review.flags.map((f) => REVIEW_FLAG_LABEL[f] ?? f).join("; ")}>
            {REVIEW_FLAG_LABEL[v.review.flags[0]] ?? v.review.flags[0]}
            {v.review.flags.length > 1 ? ` +${v.review.flags.length - 1}` : ""}
          </span>
        ) : null}
        {v.householdSize > 1 ? <span className="text-2xs text-muted">{`Xonadon: ${v.householdSize} talaba`}</span> : null}
      </span>
    ),
  };
  const columns: Column<VisitDto>[] = [
    ...(selectable ? [selectColumn] : []),
    {
      id: "visitedAt",
      header: "Sana, vaqt",
      sortable: true,
      cell: (v) => (
        <Link href={modal.hrefFor(v.id)} scroll={false} onClick={openLink} className="te-num whitespace-nowrap text-fg hover:underline" aria-label={`Tashrif tafsiloti: ${v.studentName}, ${formatDateTime(v.visitedAt)}`}>
          {formatDateTime(v.visitedAt)}
        </Link>
      ),
    },
    ...(showTutor ? [{ id: "tutorName", header: "Tyutor", sortable: true, truncate: true, cell: (v: VisitDto) => v.tutorName }] : []),
    {
      id: "studentName",
      header: "Talaba",
      sortable: true,
      minWidth: 200,
      cell: (v) => (
        <Link href={`/students/${v.studentId}`} onClick={stop} className="font-medium text-fg hover:underline">
          {v.studentName}
        </Link>
      ),
    },
    reviewColumn,
    { id: "kind", header: "Turi", cell: (v) => KIND_LABEL[v.kind] ?? v.kind },
    { id: "result", header: "Natija / izoh", truncate: true, minWidth: 200, cell: (v) => [v.result, v.note].filter(Boolean).join(" · ") || "—" },
    {
      id: "geo",
      header: "Joylashuv",
      cell: (v) =>
        v.geo && v.far && v.distanceKm != null ? (
          <Badge tone="warning" size="sm" icon="alert">
            {`Uzoq ~${formatNumber(v.distanceKm)} km`}
          </Badge>
        ) : v.geo ? (
          <Badge tone="success" size="sm" icon="check">
            Joylashuv bor
          </Badge>
        ) : (
          <Badge tone="neutral" size="sm">
            Joylashuvsiz
          </Badge>
        ),
    },
    {
      id: "files",
      header: "Foto / akt",
      cell: (v) =>
        v.photoCount || v.actCount ? <span className="te-num whitespace-nowrap">{[v.photoCount ? `Foto ${formatNumber(v.photoCount)}` : null, v.actCount ? `Akt ${formatNumber(v.actCount)}` : null].filter(Boolean).join(" · ")}</span> : <span className="text-subtle">—</span>,
    },
    // D-127: "Hujjat" — qabul qilingan tashrif akti modalning "Akt" tabida.
    { id: "act", header: "Hujjat", minWidth: 140, cell: (v) => <ActLinkCell v={v} number={acts[v.id]} /> },
    { id: "source", header: "Manba", cell: (v) => (v.source === "hemis" ? "HEMIS" : "ERP") },
    // HEMIS push (flag `visits.push_to_hemis`) yoqilmagan — ustun bo'sh bo'lsa joy egallamaydi (Amallar ko'rinadi).
    ...(rows.some((v) => v.hemisPushStatus) ? [pushColumn] : []),
    {
      id: "actions",
      header: "Amallar",
      cell: (v) => (
        <span className="flex items-center gap-1 whitespace-nowrap">
          {/* Tafsilot — sana katagidagi havola. Tahrir/o'chirish — faqat muallif, 24 soat ichida (`canEdit` serverda hisoblanadi). */}
          {v.canEdit ? (
            <>
              <Link href={`/visits/${v.id}/edit`} onClick={stop} className="rounded px-1.5 py-1 text-sm text-link hover:underline" aria-label={`Tahrirlash: ${v.studentName}`}>
                Tahrirlash
              </Link>
              {/* D-128: tasdiqlangan/rad etilgan tashrif o'chirilmaydi (server ham 409). */}
              {v.canDelete ? (
                <Link href={`/visits/${v.id}/edit#delete`} onClick={stop} className="rounded px-1.5 py-1 text-sm text-danger-fg hover:underline" aria-label={`O'chirish: ${v.studentName}`}>
                  O&apos;chirish
                </Link>
              ) : (
                <span className="cursor-not-allowed rounded px-1.5 py-1 text-sm text-subtle" title="Tasdiqlangan/rad etilgan hujjatni o'chirib bo'lmaydi" aria-disabled="true">
                  O&apos;chirish
                </span>
              )}
            </>
          ) : (
            <Link href={modal.hrefFor(v.id)} scroll={false} onClick={openLink} className="rounded px-1.5 py-1 text-sm text-link hover:underline">
              Batafsil
            </Link>
          )}
        </span>
      ),
    },
  ];
  return (
    <Table
      caption={caption}
      columns={columns}
      rows={rows}
      getRowId={(v) => v.id}
      sort={toSortState(sort)}
      onSortChange={(s) => update({ sort: sortParam(s) })}
      onRowClick={(v) => modal.open(v.id)}
      stickyHeader
      empty={
        filtered ? (
          <EmptyState variant="no-results" compact onClearFilters={() => update({ q: undefined, faculty: undefined, period: undefined })} />
        ) : (
          canCreate ? (
            <EmptyState
              compact
              title="Hali tashrif kiritmagansiz"
              description="Talabaga tashrif buyurgach, uni shu yerdan kiriting — qamrov ko'rsatkichlari avtomatik yangilanadi."
              action={
                <ButtonLink href="/visits/new" variant="primary" size="sm" iconLeft="plus">
                  Tashrif qo&apos;shish
                </ButtonLink>
              }
            />
          ) : (
            <EmptyState compact title="Tashriflar hali yo'q" description="Tyutorlar tashrifni ERP'da (Tashriflarim → Tashrif qo'shish) kiritgach shu yerda ko'rinadi." />
          )
        )
      }
    />
  );
}
