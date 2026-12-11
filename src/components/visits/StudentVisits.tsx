"use client";

import Link from "next/link";
import { Badge, Chip, Drawer, EmptyState, formatDateTime, formatNumber, Table, type Column } from "@/components/ui";
import type { TutorStudentVisitRow } from "@/server/visits";
import { useUrlUpdate } from "@/components/tutors/UrlControls";
import type { StudentShow, StudentVisitsPanelData } from "./data.server";

/*
 * Tyutor talabalari kesimida tashrif holati: filtr `?show=all|visited|not_visited` (URL'da, "orqaga" ishlaydi).
 * Har filtr FAQAT o'z yozuvlarini ko'rsatadi (server filtrlaydi):
 *  - "Tashrif etilgan" — oynadagi oxirgi tashrif: sana/vaqt, turi, tyutor, natija/izoh, joylashuv bor-yo'qligi, tashriflar soni;
 *  - "Etilmagan" — umuman oxirgi tashrif (bo'lsa) va undan beri o'tgan kunlar; hech qachon bo'lmagan → "Hech qachon".
 */

export const KIND_LABEL: Record<string, string> = { home: "Uyiga", dorm: "TTJ (yotoqxona)", rent: "Ijara", online: "Onlayn", other: "Boshqa" };

const SHOW_ITEMS: { id: StudentShow; label: string }[] = [
  { id: "all", label: "Hammasi" },
  { id: "visited", label: "Tashrif etilgan" },
  { id: "not_visited", label: "Tashrif etilmagan" },
];

function Days({ r }: { r: TutorStudentVisitRow }) {
  if (r.daysSinceLast == null) return <span className="font-medium text-warning-fg">Hech qachon</span>;
  if (r.daysSinceLast === 0) return <span>Bugun</span>;
  return <span className={r.visited ? undefined : r.daysSinceLast > 30 ? "font-medium text-danger-fg" : "text-warning-fg"}>{`${formatNumber(r.daysSinceLast)} kun`}</span>;
}

function Geo({ r }: { r: TutorStudentVisitRow }) {
  if (!r.lastVisit) return <span className="text-subtle">—</span>;
  return r.lastVisit.hasGeo ? (
    <Badge tone="success" size="sm" icon="check">
      Joylashuv bor
    </Badge>
  ) : (
    <Badge tone="neutral" size="sm">
      Joylashuvsiz
    </Badge>
  );
}

function columnsFor(show: StudentShow): Column<TutorStudentVisitRow>[] {
  const student: Column<TutorStudentVisitRow> = {
    id: "fullName",
    header: "Talaba",
    minWidth: 220,
    cell: (r) => (
      <span className="min-w-0">
        <Link href={`/students/${r.studentId}`} className="block truncate font-medium text-fg hover:underline">
          {r.fullName}
        </Link>
        <span className="block truncate text-xs text-muted">{r.groupName ?? "Guruh ko'rsatilmagan"}</span>
      </span>
    ),
  };
  const status: Column<TutorStudentVisitRow> = {
    id: "status",
    header: "Holat",
    cell: (r) =>
      r.visited ? (
        <Badge tone="success" size="sm">
          Tashrif etilgan
        </Badge>
      ) : (
        <Badge tone="warning" size="sm">
          Etilmagan
        </Badge>
      ),
  };
  const when: Column<TutorStudentVisitRow> = {
    id: "visitedAt",
    header: show === "not_visited" ? "Oxirgi tashrif (umuman)" : show === "visited" ? "Tashrif sanasi, vaqti" : "Oxirgi tashrif",
    cell: (r) => (r.lastVisit ? <span className="te-num whitespace-nowrap">{formatDateTime(r.lastVisit.visitedAt)}</span> : <span className="text-subtle">Tashrif yo&apos;q</span>),
  };
  const kind: Column<TutorStudentVisitRow> = { id: "kind", header: "Turi", cell: (r) => (r.lastVisit ? (KIND_LABEL[r.lastVisit.kind] ?? r.lastVisit.kind) : "—") };
  const tutor: Column<TutorStudentVisitRow> = { id: "tutorName", header: "Tyutor", truncate: true, cell: (r) => r.lastVisit?.tutorName ?? "—" };
  const result: Column<TutorStudentVisitRow> = {
    id: "result",
    header: "Natija / izoh",
    minWidth: 200,
    cell: (r) => {
      const v = r.lastVisit;
      if (!v) return "—";
      const text = [v.result, v.note].filter(Boolean).join(" · ");
      return text ? (
        <span className="line-clamp-2" title={text}>
          {text}
        </span>
      ) : (
        <span className="text-subtle">Kiritilmagan</span>
      );
    },
  };
  const geo: Column<TutorStudentVisitRow> = { id: "geo", header: "Joylashuv", cell: (r) => <Geo r={r} /> };
  const count: Column<TutorStudentVisitRow> = { id: "windowVisits", header: "Tashriflar (davrda)", align: "end", cell: (r) => formatNumber(r.windowVisits) };
  const days: Column<TutorStudentVisitRow> = { id: "days", header: "Oxirgi tashrifdan beri", align: "end", cell: (r) => <Days r={r} /> };

  if (show === "visited") return [student, when, kind, tutor, result, geo, count];
  if (show === "not_visited") return [student, days, when, kind, tutor];
  return [student, status, when, kind, result, geo, days];
}

function emptyFor(show: StudentShow, windowLabel: string) {
  if (show === "visited") return <EmptyState compact title="Tashrif etilgan talaba yo'q" description={`Tanlangan davrda (${windowLabel}) bu tyutor talabalariga tashrif qayd etilmagan.`} />;
  if (show === "not_visited") return <EmptyState compact title="Barcha talabalarga tashrif etilgan" />;
  return <EmptyState compact title="Talaba biriktirilmagan" description="Tyutorga faol biriktirilgan talaba yo'q (HEMIS biriktirishi sinxronlanmagan bo'lishi mumkin)." />;
}

/** Filtr chiplari + jadval. Drawer ichida ham, tyutor rejimida sahifada ham ishlatiladi. */
export function StudentVisitsPanel({ data, density = "comfortable" }: { data: StudentVisitsPanelData; density?: "comfortable" | "compact" }) {
  const { update, pending } = useUrlUpdate();
  const counts: Record<StudentShow, number> = { all: data.counts.all, visited: data.counts.visited, not_visited: data.counts.notVisited };
  const caption = SHOW_ITEMS.find((i) => i.id === data.show)?.label ?? "";
  return (
    <div className="flex flex-col gap-3" aria-busy={pending || undefined}>
      <div role="group" aria-label="Talabalar filtri" className="flex flex-wrap items-center gap-1.5">
        {SHOW_ITEMS.map((it) => (
          // I-QX10: drawer ochilganda fokus tanlangan chipga tushadi ("Hammasi" emas) — ikkita "faol" ko'rinmaydi
          <Chip key={it.id} data-autofocus={data.show === it.id ? "" : undefined} selected={data.show === it.id} count={counts[it.id]} tone={it.id === "visited" ? "success" : it.id === "not_visited" ? "warning" : undefined} onClick={() => update({ show: it.id === "all" ? undefined : it.id }, { keepPage: true })}>
            {it.label}
          </Chip>
        ))}
      </div>
      <p className="text-xs text-muted">{`Davr: ${data.windowLabel}. "Tashrif etilgan" — shu davrda tyutor kamida bir marta tashrif etgan faol biriktirilgan talabalar.`}</p>
      <Table caption={`Talabalar: ${caption}`} columns={columnsFor(data.show)} rows={data.rows} getRowId={(r) => r.studentId} density={density} empty={emptyFor(data.show, data.windowLabel)} />
    </div>
  );
}

/** Tyutor qatori bosilganda ochiladigan drawer (`?tutor=<id>&show=`). Yopish → `tutor` va `show` tozalanadi. */
export function TutorStudentsDrawer({ data }: { data: StudentVisitsPanelData | null }) {
  const { update } = useUrlUpdate();
  return (
    <Drawer
      open={data != null}
      onClose={() => update({ tutor: undefined, show: undefined }, { keepPage: true })}
      title={data ? data.tutorName : "Talabalar"}
      description={data ? `${formatNumber(data.counts.all)} ta biriktirilgan talaba · ${formatNumber(data.counts.visited)} tashrif etilgan · ${formatNumber(data.counts.notVisited)} etilmagan` : undefined}
      size="lg"
    >
      {data ? <StudentVisitsPanel data={data} density="compact" /> : null}
    </Drawer>
  );
}
