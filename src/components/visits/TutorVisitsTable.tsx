"use client";

import Link from "next/link";
import { Badge, EmptyState, formatDateTime, formatNumber, StatusPill, Table, type Column } from "@/components/ui";
import type { VisitDto } from "@/server/visits";
import { GEO_FLAG_LABEL, KIND_LABEL, REVIEW_FLAG_LABEL, REVIEW_STATUS_LABEL, REVIEW_STATUS_TONE } from "./labels";
import { useVisitModal } from "./VisitModalShell";
import { ActLinkCell } from "./ActLinkCell";

/*
 * D-124: tyutor sahifasi → Tashriflari jadvali. Qator (yoki sana havolasi) → modal `?visit=<id>` (sahifadan chiqmasdan).
 * Ustunlar: sana, talaba, tur, xonadon, masofa/uzoq, suratlar, shubhali belgilar, holat. ID ko'rsatilmaydi.
 */

/** Jadvaldagi "shubhali" belgilar — modaldagi ro'yxat bilan bir xil asos (joylashuv flag'lari, uzoq, past aniqlik, fotosiz, surat belgilari). */
export function suspicionShort(v: VisitDto): string[] {
  const out = v.geoFlags.map((f) => GEO_FLAG_LABEL[f] ?? f);
  if (v.far) out.push("Talaba manzilidan uzoq");
  if (v.geo?.accuracyM != null && v.geo.accuracyM > 100) out.push("GPS aniqligi past");
  if (v.photoStatus === "missing") out.push("Fotosiz");
  if (v.review.flags.includes("capture_flags")) out.push(REVIEW_FLAG_LABEL.capture_flags ?? "Surat shubhali");
  return [...new Set(out)];
}

export function TutorVisitsTable({ rows, filtered, acts = {} }: { rows: VisitDto[]; filtered: boolean; acts?: Record<string, string> }) {
  const { open, hrefFor, mark } = useVisitModal();
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const columns: Column<VisitDto>[] = [
    {
      id: "visitedAt",
      header: "Sana",
      cell: (v) => (
        <Link
          href={hrefFor(v.id)}
          scroll={false}
          onClick={(e) => {
            e.stopPropagation();
            mark();
          }}
          className="te-num whitespace-nowrap text-fg hover:underline"
          aria-label={`Tashrifni ochish: ${v.studentName}, ${formatDateTime(v.visitedAt)}`}
        >
          {formatDateTime(v.visitedAt)}
        </Link>
      ),
    },
    {
      id: "student",
      header: "Talaba",
      minWidth: 200,
      cell: (v) => (
        <Link href={`/students/${v.studentId}`} onClick={stop} className="font-medium text-fg hover:underline">
          {v.studentName}
        </Link>
      ),
    },
    { id: "kind", header: "Turi", cell: (v) => KIND_LABEL[v.kind] ?? v.kind },
    { id: "hh", header: "Xonadon", align: "end", cell: (v) => (v.householdSize > 1 ? `${formatNumber(v.householdSize)} talaba` : <span className="text-subtle">—</span>) },
    {
      id: "dist",
      header: "Masofa",
      cell: (v) =>
        v.distanceKm == null ? (
          <span className="text-subtle">{v.geo ? "manzil yo'q" : "GPS yo'q"}</span>
        ) : v.far ? (
          <Badge tone="warning" size="sm" icon="alert">{`Uzoq ~${formatNumber(v.distanceKm)} km`}</Badge>
        ) : (
          <span className="te-num whitespace-nowrap">{`~${formatNumber(v.distanceKm)} km`}</span>
        ),
    },
    { id: "photos", header: "Suratlar", align: "end", cell: (v) => (v.photoCount ? formatNumber(v.photoCount) : <span className="text-subtle">0</span>) },
    {
      id: "sus",
      header: "Shubhali",
      minWidth: 140,
      cell: (v) => {
        const s = suspicionShort(v);
        return s.length ? (
          <span title={s.join("; ")} className="inline-flex">
            <Badge tone="warning" size="sm" icon="alert">{`${formatNumber(s.length)} belgi`}</Badge>
          </span>
        ) : (
          <span className="text-subtle">—</span>
        );
      },
    },
    {
      id: "status",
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
        </span>
      ),
    },
    {
      id: "act",
      header: "Hujjat",
      minWidth: 140,
      // D-127: modal "Akt" tabida ochiladi (`?visit=<id>&view=act`); chop etish — tab ichidagi alohida tugma.
      cell: (v) => <ActLinkCell v={v} number={acts[v.id]} />,
    },
  ];
  return (
    <Table
      caption="Tyutor tashriflari"
      columns={columns}
      rows={rows}
      getRowId={(v) => v.id}
      onRowClick={(v) => open(v.id)}
      stickyHeader
      empty={filtered ? <EmptyState variant="no-results" compact /> : <EmptyState compact title="Tashrif yo'q" description="Tyutor hali tashrif kiritmagan (yoki tanlangan holatda tashrif yo'q)." />}
    />
  );
}
