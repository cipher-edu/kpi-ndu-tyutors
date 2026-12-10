import Link from "next/link";
import { Alert, ButtonLink, EmptyState, formatNumber, formatPercent, formatScore, Icon, LinkTabs, PageHeader, Pagination, StatCard, Table, type Column } from "@/components/ui";
import type { MetricCell, MetricColumn, MonitoringRow } from "@/server/monitoring";
import { Dash, reasonText } from "@/components/dashboard/NotSynced";
import { DataMeta } from "@/components/dashboard/PageBits";
import type { Loaded } from "@/components/dashboard/load.server";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { LoadError } from "@/components/tutors/LoadError";
import { FilterBar } from "@/components/tutors/UrlControls";
import { MONITORING_TAB_LABEL, MONITORING_TABS, type MonitoringResult, type MonitoringTab } from "./data.server";

/*
 * Tyutor monitoringi (dashboard-monitoring §4): 9 tab, tyutor kesimida jadval. Har katak — B3 servisidan (snapshot / jonli hisob,
 * lokal baza). Manbasiz katak — "—" + sabab (tooltip), manbasiz ustun — sarlavhada ⓘ. Soxta 0 yo'q (D-62d).
 */

function fmt(c: MetricCell, unit: string | null): React.ReactNode {
  if (c.value == null) return <Dash reason={c.reason} />;
  switch (unit) {
    case "pct":
      return (
        <span title={c.numerator != null && c.denominator != null ? `${formatNumber(c.numerator)} / ${formatNumber(c.denominator)}` : undefined}>{formatPercent(c.value)}</span>
      );
    case "gpa":
      return formatScore(c.value);
    case "days":
      return `${formatNumber(c.value)} kun`;
    case "hours":
      return `${formatNumber(c.value)} soat`;
    default:
      return formatNumber(c.value);
  }
}

function SortHeader({ col, label, sp, path, sort }: { col: string; label: React.ReactNode; sp: SearchParams; path: string; sort: string | null }) {
  const cur = sort === col ? "asc" : sort === `-${col}` ? "desc" : null;
  const next = cur === "desc" ? col : `-${col}`;
  return (
    <Link href={hrefWith(path, sp, { sort: next, page: undefined })} className="inline-flex items-center gap-1 hover:text-fg" aria-sort={cur === "asc" ? "ascending" : cur === "desc" ? "descending" : undefined}>
      {label}
      {cur ? <Icon name={cur === "asc" ? "arrowUp" : "arrowDown"} size={12} /> : null}
    </Link>
  );
}

export function MonitoringView({ tab, res, sp, canSync }: { tab: MonitoringTab; res: Loaded<MonitoringResult>; sp: SearchParams; canSync: boolean }) {
  const path = `/monitoring/${tab}`;
  const keep = { faculty: typeof sp.faculty === "string" ? sp.faculty : undefined, q: typeof sp.q === "string" ? sp.q : undefined };
  const tabs = <LinkTabs aria-label="Monitoring bo'limlari" value={tab} items={MONITORING_TABS.map((id) => ({ id, label: MONITORING_TAB_LABEL[id], href: hrefWith(`/monitoring/${id}`, {}, keep) }))} />;
  const header = (meta?: React.ReactNode) => (
    <PageHeader title="Tyutor monitoringi" description="Har bir tyutor kesimida ko'rsatkichlar — HEMIS sinxroni va ERP yozuvlari asosida." meta={meta} tabs={tabs} />
  );
  if (!res.ok) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <LoadError error={res.error} retryHref={hrefWith(path, sp, {})} />
      </div>
    );
  }
  const d = res.data;
  const locked = d.faculties.find((f) => f.id === d.lockedFacultyId);
  const colReasons = d.columns.filter((c) => c.reason);
  const allMissing = d.columns.length > 0 && colReasons.length === d.columns.length;

  const columns: Column<MonitoringRow>[] = [
    {
      id: "fullName",
      header: <SortHeader col="fullName" label="F.I.O." sp={sp} path={path} sort={d.sort} />,
      sticky: "start",
      minWidth: 240,
      cell: (r) => (
        <Link href={`/tutors/${r.tutorId}`} className="font-medium text-fg hover:text-primary hover:underline">
          {r.fullName}
        </Link>
      ),
    },
    { id: "facultyName", header: <SortHeader col="facultyName" label="Fakultet" sp={sp} path={path} sort={d.sort} />, minWidth: 180, truncate: true, cell: (r) => r.facultyName ?? "—" },
    ...d.columns.map(
      (c: MetricColumn): Column<MonitoringRow> => ({
        id: c.key,
        align: "end",
        minWidth: 110,
        header: (
          <span className="inline-flex items-center gap-1" title={c.reason ? `Sinxronlanmagan: ${reasonText(c.reason)}` : undefined}>
            <SortHeader col={c.key} label={c.name.uz} sp={sp} path={path} sort={d.sort} />
            {c.reason ? <Icon name="info" size={12} className="text-warning-fg" aria-label={`Sinxronlanmagan: ${reasonText(c.reason)}`} /> : null}
          </span>
        ),
        cell: (r) => fmt(r.metrics[c.key] ?? { value: null, numerator: null, denominator: null }, c.unit),
      }),
    ),
  ];
  const hasTotals = Object.keys(d.totals).length > 0;
  const footer = hasTotals ? (
    <tr>
      <td className="px-3 py-2 text-sm font-semibold text-fg">Jami</td>
      <td className="px-3 py-2" />
      {d.columns.map((c) => (
        <td key={c.key} className="te-num px-3 py-2 text-right text-sm">
          {d.totals[c.key] ? fmt(d.totals[c.key]!, c.unit) : <Dash reason={c.reason} />}
        </td>
      ))}
    </tr>
  ) : undefined;
  const cards = hasTotals ? d.columns.filter((c) => !c.reason && d.totals[c.key]?.value != null).slice(0, 4) : [];

  return (
    <div className="flex flex-col gap-6">
      {header(<DataMeta asOf={res.asOf}>{`${formatNumber(d.total)} ta tyutor`}</DataMeta>)}

      {d.coverage.linkedTutors === 0 ? (
        <Alert tone="warning">
          Sinxronlanmagan: {reasonText("no_tutor_links")}. Talabaga bog&apos;liq ko&apos;rsatkichlar tyutorga guruh biriktirilgach paydo bo&apos;ladi
          (0 / {formatNumber(d.coverage.totalTutors)} tyutor).{" "}
          {canSync ? (
            <Link href="/settings/sync" className="font-medium underline">
              Sinxronlash holati
            </Link>
          ) : null}
        </Alert>
      ) : d.coverage.linkedTutors < d.coverage.totalTutors ? (
        <p className="text-xs text-muted">
          Biriktirish: {formatNumber(d.coverage.linkedTutors)} / {formatNumber(d.coverage.totalTutors)} tyutorda bor · HEMIS tyutor kabineti ulangan: {formatNumber(d.coverage.tutorApi)}
        </p>
      ) : null}

      {cards.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((c) => (
            <StatCard key={c.key} label={c.name.uz} value={fmt(d.totals[c.key]!, c.unit)} icon="activity" />
          ))}
        </div>
      ) : null}

      <FilterBar idBase="mon" search={{ placeholder: "Tyutor F.I.O." }} fields={[{ key: "faculty", label: "Fakultet", options: d.faculties.map((f) => ({ value: f.id, label: f.name })), lockedLabel: locked?.name }]} />

      {allMissing ? (
        <div className="rounded-card border border-line bg-surface">
          <EmptyState
            icon="refresh"
            title={`Sinxronlanmagan: ${reasonText(colReasons[0]!.reason)}`}
            description={`"${MONITORING_TAB_LABEL[tab]}" ko'rsatkichlari uchun manba hali yo'q.`}
            action={canSync ? <ButtonLink href="/settings/sync" size="sm">Sinxronlash holati</ButtonLink> : undefined}
          />
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <Table caption={`Monitoring: ${MONITORING_TAB_LABEL[tab]}`} columns={columns} rows={d.items} getRowId={(r) => r.tutorId} footer={footer} empty={<EmptyState variant="no-results" compact />} />
        </div>
        {d.total > 0 ? <Pagination page={d.page} size={d.size} total={d.total} /> : null}
        <p className="text-2xs text-subtle">
          {d.source === "snapshot" ? "Manba: kunlik snapshot (monitoring_snapshots)" : "Manba: jonli hisob (lokal HEMIS ma'lumoti; kunlik snapshot hali qurilmagan)"}
          {colReasons.length && !allMissing ? ` · ${colReasons.map((c) => `${c.name.uz}: ${reasonText(c.reason)}`).join(" · ")}` : ""}
        </p>
      </div>
    </div>
  );
}
