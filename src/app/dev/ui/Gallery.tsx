"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Chip,
  Drawer,
  EmptyState,
  FieldRow,
  FilterChips,
  IconButton,
  Input,
  PageHeader,
  Select,
  SkeletonCard,
  StatCard,
  StatGrid,
  StatusPill,
  Table,
  TabPanel,
  Tabs,
  useToast,
  type Column,
  type SortState,
} from "@/components/ui";

/*
 * UI kit 1-qism vitrinasi — FAQAT komponent holatlari (D-62d): domen ma'lumoti (ism, fakultet, KPI, son) yo'q.
 * Jadval qatorlari — "Element N" + indeks (saralash/drawer/holatlarni ko'rsatish uchun), StatCard — "—" qiymat.
 */
type Item = { id: string; name: string; group: string; value: number; status: "approved" | "in_review" | "returned" };
const ITEMS: Item[] = (["approved", "returned", "in_review", "approved"] as const).map((status, i) => ({
  id: `e${i + 1}`,
  name: `Element ${i + 1}`,
  group: `Guruh ${String.fromCharCode(65 + i)}`,
  value: i + 1,
  status,
}));

export function Gallery({ role, roles }: { role: string; roles: readonly string[] }) {
  const toast = useToast();
  const [tab, setTab] = useState("components");
  const [chips, setChips] = useState<string[]>([]);
  const [sort, setSort] = useState<SortState>({ id: "value", dir: "desc" });
  const [open, setOpen] = useState<Item | null>(null);
  const [state, setState] = useState<"data" | "loading" | "empty" | "error">("data");

  const rows = useMemo(() => {
    const r = [...ITEMS];
    if (sort) r.sort((a, b) => (sort.id === "name" ? a.name.localeCompare(b.name) : a.value - b.value) * (sort.dir === "asc" ? 1 : -1));
    return r;
  }, [sort]);

  const columns: Column<Item>[] = [
    { id: "name", header: "Element", cell: (r) => <span className="font-medium">{r.name}</span>, sortable: true, sticky: "start" },
    { id: "group", header: "Guruh", cell: (r) => r.group },
    { id: "value", header: "Indeks", cell: (r) => r.value, align: "end", sortable: true },
    { id: "status", header: "Holat", cell: (r) => <StatusPill domain="submission" status={r.status} size="sm" /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="UI kit — 1-qism"
        description="F1 dev vitrinasi — faqat komponent holatlari, ma'lumot emas. Production'da mavjud emas."
        meta={
          <>
            <span>Rol:</span>
            {roles.map((r) => (
              <Link key={r} href={`?role=${r}`} aria-current={r === role ? "page" : undefined} className={r === role ? "font-semibold text-link" : "text-link hover:underline"}>
                {r}
              </Link>
            ))}
          </>
        }
        actions={
          <Button variant="primary" iconLeft="plus" onClick={() => toast.success("Saqlandi", "Toast komponenti")}>
            Toast
          </Button>
        }
        tabs={
          <Tabs
            aria-label="Vitrina bo'limlari"
            idBase="g"
            value={tab}
            onChange={setTab}
            items={[
              { id: "components", label: "Komponentlar" },
              { id: "table", label: "Jadval", count: ITEMS.length },
              { id: "states", label: "Holatlar", dot: "warning" },
            ]}
          />
        }
      />

      <TabPanel idBase="g" id="components" value={tab} className="flex flex-col gap-6">
        <StatGrid>
          <StatCard label="StatCard — split" value="—" icon="graduation" split={[{ label: "qism A", value: "—" }, { label: "qism B", value: "—" }]} />
          <StatCard label="StatCard — delta +" value="—" icon="users" tone="info" delta={1} deltaLabel="delta" />
          <StatCard label="StatCard — delta −" value="—" unit="%" icon="mapPin" tone="warning" delta={-1} />
          <StatCard label="StatCard — loading" value="—" icon="star" tone="success" loading />
        </StatGrid>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Tugmalar" actions={<Button size="xs" shape="pill">Barchasi</Button>}>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary">Asosiy</Button>
              <Button>Ikkilamchi</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="soft">Soft</Button>
              <Button variant="danger">O&apos;chirish</Button>
              <Button variant="danger-ghost">Rad etish</Button>
              <Button variant="link">Havola</Button>
              <Button loading>Saqlanmoqda</Button>
              <IconButton icon="refresh" label="Yangilash" variant="secondary" />
              <IconButton icon="bell" label="Bildirishnomalar (dot)" dot />
            </div>
          </Card>
          <Card title="Nishonlar va chiplar">
            <div className="flex flex-wrap gap-2">
              {(["draft", "submitted", "in_review", "returned", "approved", "rejected"] as const).map((s) => (
                <StatusPill key={s} domain="submission" status={s} />
              ))}
              <StatusPill domain="sync" status="running" />
              <Badge tone="violet" icon="edit">Qo&apos;lda tuzatilgan</Badge>
              <Badge tone="danger" variant="solid">Kritik</Badge>
              <Badge tone="info" variant="outline" dot>Yangi</Badge>
            </div>
            <FilterChips
              className="mt-4"
              label="Risk filtri"
              allLabel="Hammasi"
              value={chips}
              onChange={setChips}
              options={[
                { value: "high", label: "Danger", tone: "danger" },
                { value: "medium", label: "Warning", tone: "warning" },
                { value: "stable", label: "Success", tone: "success" },
              ]}
            />
            <div className="mt-3 flex gap-2">
              <Chip removable size="sm">Filtr: qiymat</Chip>
            </div>
          </Card>
          <Card title="Forma">
            <div className="flex flex-col gap-4">
              <FieldRow id="g-name" label="Matn maydoni" required hint="Yordamchi matn">
                {(p) => <Input {...p} placeholder="Matn" />}
              </FieldRow>
              <FieldRow id="g-search" label="Qidiruv">
                {(p) => <Input {...p} iconLeft="search" placeholder="Qidiruv…" />}
              </FieldRow>
              <FieldRow id="g-fac" label="Tanlash" error="Variantni tanlang">
                {(p) => <Select {...p} placeholder="Tanlang…" options={[{ value: "a", label: "Variant A" }, { value: "b", label: "Variant B" }]} />}
              </FieldRow>
            </div>
          </Card>
          <Card title="Ogohlantirishlar">
            <div className="flex flex-col gap-3">
              <Alert tone="info" title="Info">Ma&apos;lumot xabari (komponent).</Alert>
              <Alert tone="warning">Ogohlantirish xabari (komponent).</Alert>
              <Alert tone="danger" title="Xato" role="status">Ma&apos;lumotni yuklab bo&apos;lmadi.</Alert>
            </div>
          </Card>
        </div>
      </TabPanel>

      <TabPanel idBase="g" id="table" value={tab} className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jadval holati">
          {(["data", "loading", "empty", "error"] as const).map((s) => (
            <Chip key={s} size="sm" selected={state === s} onClick={() => setState(s)}>
              {s}
            </Chip>
          ))}
        </div>
        <Table
          caption="Table (komponent namunasi)"
          columns={columns}
          rows={state === "empty" ? [] : rows}
          getRowId={(r) => r.id}
          sort={sort}
          onSortChange={setSort}
          onRowClick={setOpen}
          activeRowId={open?.id}
          rowTone={(r) => (r.status === "returned" ? "danger" : undefined)}
          loading={state === "loading"}
          error={state === "error"}
          requestId="a1b2c3"
          onRetry={() => setState("data")}
        />
      </TabPanel>

      <TabPanel idBase="g" id="states" value={tab} className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard />
        <Card padding="none"><EmptyState compact /></Card>
        <Card padding="none"><EmptyState variant="no-results" compact onClearFilters={() => setChips([])} /></Card>
        <Card padding="none"><EmptyState variant="forbidden" compact /></Card>
        <EmptyState variant="error" compact requestId="a1b2c3" onRetry={() => toast.toast({ title: "Qayta urinilmoqda…", tone: "info" })} />
        <Card padding="none"><EmptyState variant="disabled" compact /></Card>
      </TabPanel>

      <Drawer
        open={open != null}
        onClose={() => setOpen(null)}
        size="lg"
        title={open?.name ?? ""}
        description={open?.group}
        footer={
          <>
            <Button onClick={() => setOpen(null)}>Yopish</Button>
            <Button variant="primary" onClick={() => toast.success("Tasdiqlandi")}>Tasdiqlash</Button>
          </>
        }
      >
        {open ? (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <dt className="text-muted">Indeks</dt>
            <dd className="te-num text-right">{open.value}</dd>
            <dt className="text-muted">Holat</dt>
            <dd className="text-right"><StatusPill domain="submission" status={open.status} size="sm" /></dd>
          </dl>
        ) : null}
      </Drawer>
    </div>
  );
}
