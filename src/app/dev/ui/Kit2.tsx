"use client";

import { useMemo, useState } from "react";
import { BarChart, Card, ChartCard, Chip, DataTable, Donut, KpiRing, Progress, ZONE_DEFAULTS, zoneOf, type DataColumn, type SortState } from "@/components/ui";

/*
 * UI kit 2-qism vitrinasi — FAQAT komponent holatlari (D-62d). Domen ma'lumoti yo'q: qatorlar "Element N", qiymatlar —
 * indeks (saralash/sahifalash/ranglarni ko'rsatish uchun), KPI ring/progress — zona chegaralari (DESIGN §3/§5) qiymatlari.
 */

type Row = { id: string; label: string; group: string; value: number };

const GROUPS = ["A", "B", "C", "D", "E", "F", "G"];
const N = 120;
const ROWS: Row[] = Array.from({ length: N }, (_, i) => ({ id: `e${i + 1}`, label: `Element ${i + 1}`, group: GROUPS[i % GROUPS.length]!, value: i + 1 }));

const columns: DataColumn<Row>[] = [
  { id: "label", header: "Element", cell: (r) => r.label, sortable: true, sortValue: (r) => r.value, sticky: "start", minWidth: 160 },
  { id: "group", header: "Guruh", cell: (r) => r.group, sortable: true, sortValue: (r) => r.group, hideable: true },
  { id: "value", header: "Indeks", cell: (r) => r.value, align: "end", sortable: true, sortValue: (r) => r.value },
  {
    id: "bar",
    header: "Progress (indeks % 101)",
    cell: (r) => <Progress value={r.value % 101} thresholds={ZONE_DEFAULTS.visitCoverage} showValue aria-label="Progress" className="w-32" />,
    exportValue: (r) => r.value % 101,
    hideable: true,
  },
];

type TableState = "data" | "loading" | "empty" | "error";

export function Kit2() {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(50);
  const [sort, setSort] = useState<SortState>({ id: "value", dir: "desc" });
  const [q, setQ] = useState("");
  const [state, setState] = useState<TableState>("data");
  const filtered = useMemo(() => {
    const f = q ? ROWS.filter((r) => r.label.toLowerCase().includes(q.toLowerCase())) : ROWS;
    const k = sort ? columns.find((c) => c.id === sort.id)?.sortValue : undefined;
    if (!sort || !k) return f;
    return [...f].sort((a, b) => {
      const va = k(a) ?? -Infinity;
      const vb = k(b) ?? -Infinity;
      return (va < vb ? -1 : va > vb ? 1 : 0) * (sort.dir === "asc" ? 1 : -1);
    });
  }, [q, sort]);
  const pageRows = state === "empty" ? [] : filtered.slice((page - 1) * size, page * size);

  // Grafik namunalari: kategoriya = rang sloti (DESIGN §6), qiymat = tartib raqami
  const slices = GROUPS.map((g, i) => ({ key: g, label: `Kategoriya ${g}`, value: i + 1 }));
  const bars = GROUPS.slice(0, 6).map((g, i) => ({ key: g, label: `Kategoriya ${g}`, values: { v: (i + 1) * 15 } }));
  const stacked = ["1", "2", "3", "4"].map((k, i) => ({ key: k, label: `Davr ${k}`, values: { a: i + 1, b: 4 - i } }));

  return (
    <section aria-labelledby="kit2" className="flex flex-col gap-6">
      <h2 id="kit2" className="text-lg font-semibold">UI kit 2-qism — komponent holatlari</h2>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="DataTable holati">
        {(["data", "loading", "empty", "error"] as const).map((s) => (
          <Chip key={s} size="sm" selected={state === s} onClick={() => setState(s)}>
            {s}
          </Chip>
        ))}
      </div>
      <DataTable
        caption="DataTable (komponent namunasi)"
        tableId="dev-kit2"
        columns={columns}
        rows={pageRows}
        getRowId={(r) => r.id}
        sort={sort}
        onSortChange={(s) => {
          setSort(s);
          setPage(1);
        }}
        search={{ value: q, onChange: (v) => (setQ(v), setPage(1)), placeholder: "Element bo'yicha qidirish" }}
        pagination={{ page, size, total: state === "empty" ? 0 : filtered.length, onPageChange: setPage, onSizeChange: (s) => (setSize(s), setPage(1)) }}
        export={{ filename: "komponent_namunasi" }}
        rowTone={(r) => (r.value % 101 < 10 ? "danger" : undefined)}
        loading={state === "loading"}
        error={state === "error"}
        requestId={state === "error" ? "dev-ui" : undefined}
        onRetry={() => setState("data")}
        stickyHeader
        maxHeight={420}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Donut — 7 kategoriya (6 + Boshqa)"
          exportName="donut_namuna"
          table={{ columns: [{ key: "label", label: "Kategoriya" }, { key: "value", label: "Qiymat", align: "end" }], rows: slices.map((d) => ({ label: d.label, value: d.value })) }}
        >
          <Donut data={slices} label="Donut namunasi" maxSlices={6} />
        </ChartCard>
        <ChartCard
          title="BarChart — gorizontal, zona + chiziq"
          table={{ columns: [{ key: "label", label: "Kategoriya" }, { key: "v", label: "Qiymat", align: "end" }], rows: bars.map((d) => ({ label: d.label, v: d.values.v })) }}
        >
          <BarChart data={bars} series={[{ key: "v", label: "Qiymat" }]} orientation="horizontal" zone={ZONE_DEFAULTS.visitCoverage} max={100} referenceLine={{ value: 80, label: "Chiziq 80" }} label="Gorizontal bar namunasi" />
        </ChartCard>
        <ChartCard title="BarChart — vertikal, stacked">
          <BarChart data={stacked} series={[{ key: "a", label: "Seriya A" }, { key: "b", label: "Seriya B" }]} stacked label="Stacked bar namunasi" />
        </ChartCard>
        <ChartCard title="Yuklanish holati" loading />
        <ChartCard title="Bo'sh holat" empty />
        <ChartCard title="Xato holati" error requestId="dev-ui" retryHref="?" />
      </div>

      <Card title="KpiRing va Progress — kategoriya/zona chegaralari">
        <div className="flex flex-wrap items-end gap-8">
          <KpiRing value={90} category="excellent" size="lg" sublabel="excellent" />
          <KpiRing value={75} category="good" size="md" sublabel="good" />
          <KpiRing value={60} category="satisfactory" size="md" sublabel="satisfactory" />
          <KpiRing value={75} category="good" forced size="md" sublabel="forced" />
          <KpiRing value={null} size="md" sublabel="null" />
          <KpiRing value={45} category="unsatisfactory" size="sm" />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Progress label="Progress (max 12)" value={6} max={12} showValue valueText="6 / 12" />
          <Progress label="Meter + zona (tutorLoad)" value={100} max={150} showValue kind="meter" zone={zoneOf(100, ZONE_DEFAULTS.tutorLoad)} />
          <Progress label="Thresholds (attendance)" value={50} showValue valueText="50%" thresholds={ZONE_DEFAULTS.attendance} size="md" />
          <Progress aria-label="Ton info, xs" value={35} tone="info" size="xs" />
        </div>
      </Card>
    </section>
  );
}
