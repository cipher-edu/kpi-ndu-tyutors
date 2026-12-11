import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasPermission, requirePageUser } from "@/server/auth";
import { listTrash, parseTrashFilter, TRASH_KIND_LABEL, TRASH_KINDS, type TrashItemDto } from "@/server/trash";
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Pagination, Table, cn, controlClasses, formatDateTime, formatNumber, type Column } from "@/components/ui";
import { TrashRowActions, TrashSettingsForm } from "@/components/trash/TrashActions";
import { purgeTrashAction, restoreTrashAction, saveTrashSettingsAction } from "./actions";

export const metadata: Metadata = { title: "Savat" };
export const dynamic = "force-dynamic";

/*
 * D-128 · Savat: o'chirilgan tashriflar, tashrif fayllari, KPI dalillari va fayllari, ota-ona aloqa yozuvlari, KPI model qoralamalari.
 * Har kim o'z savatini (o'zi o'chirgan / o'ziga tegishli) ko'radi; superadmin va admin — hammasini (filtr: kim, tur, sana, fakultet).
 * Tiklash — egasi yoki superadmin (qoidalar qayta tekshiriladi); butunlay o'chirish — faqat superadmin.
 */

type SP = Record<string, string | string[] | undefined>;
const PERMS = ["visits.create", "kpi.evidence.manage_own", "kpi.models.manage"] as const;

export default async function TrashPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser();
  if (!PERMS.some((p) => hasPermission(ctx, p))) notFound();
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const filter = parseTrashFilter(sp);
  const list = await listTrash(ctx, filter);
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  const filtered = Object.keys(filter).some((k) => k !== "page" && k !== "size");

  const columns: Column<TrashItemDto>[] = [
    { id: "kind", header: "Tur", cell: (r) => <Badge size="sm" tone="neutral">{r.kindLabel}</Badge> },
    {
      id: "title",
      header: "Nomi",
      minWidth: 220,
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="font-medium text-fg">{r.title}</span>
          <span className="text-xs text-muted">{r.detail}</span>
          {list.all && r.facultyName ? <span className="text-2xs text-subtle">{r.facultyName}</span> : null}
        </span>
      ),
    },
    { id: "by", header: "Kim o'chirgan", cell: (r) => r.deletedByName ?? <span className="text-subtle">—</span> },
    {
      id: "at",
      header: "Qachon",
      cell: (r) => (
        <span className="flex flex-col">
          <span className="te-num whitespace-nowrap">{formatDateTime(r.deletedAt)}</span>
          {r.purgeAt ? <span className="te-num whitespace-nowrap text-2xs text-subtle">{`tozalanadi: ${formatDateTime(r.purgeAt)}`}</span> : null}
        </span>
      ),
    },
    { id: "reason", header: "Sabab", minWidth: 160, cell: (r) => (r.reason ? <span className="text-sm">{r.reason}</span> : <span className="text-subtle">—</span>) },
    {
      id: "actions",
      header: "Amallar",
      cell: (r) => <TrashRowActions kind={r.kind} id={r.id} title={r.title} canRestore={r.canRestore} canPurge={r.canPurge} restore={restoreTrashAction} purge={purgeTrashAction} />,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Savat"
        description={
          list.all
            ? "Barcha foydalanuvchilar o'chirgan yozuvlar. Tiklash — egasi yoki superadmin; butunlay o'chirish — faqat superadmin."
            : "Siz o'chirgan yoki sizga tegishli yozuvlar. Tiklash mumkin; tasdiqlangan/rad etilgan hujjatlar umuman o'chirilmaydi."
        }
        meta={<span className="te-num">{`Jami: ${formatNumber(list.total)} ta`}</span>}
      />

      {list.canPurge ? (
        <Card title="Avtomatik tozalash" subtitle="Standart: o'chiq — yozuvlar va fayllar saqlanadi, faqat superadmin qo'lda o'chiradi. Har tozalash jurnalga yoziladi.">
          <TrashSettingsForm autoPurge={list.settings.autoPurge} days={list.settings.days} action={saveTrashSettingsAction} />
        </Card>
      ) : list.settings.autoPurge ? (
        <Alert tone="info">{`Savatdagi yozuvlar ${list.settings.days} kundan keyin avtomatik o'chiriladi.`}</Alert>
      ) : null}

      <form method="get" action="/trash" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5" role="search" aria-label="Savat filtri">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Tur
          <select name="kind" defaultValue={filter.kind ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {TRASH_KINDS.map((k) => (
              <option key={k} value={k}>
                {TRASH_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        {list.all ? (
          <>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Kim o&apos;chirgan
              <select name="deletedBy" defaultValue={filter.deletedBy ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {list.deleters.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Fakultet
              <select name="faculty" defaultValue={filter.faculty ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {list.faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        <label className="flex flex-col gap-1 text-xs text-muted">
          Sanadan
          <input type="date" name="from" defaultValue={filter.from ?? ""} className={sel} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Sanagacha
          <input type="date" name="to" defaultValue={filter.to ?? ""} className={sel} />
        </label>
        <div className={cn("flex items-end gap-2", list.all ? "sm:col-span-2 lg:col-span-5" : "sm:col-span-2 lg:col-span-2")}>
          <Button type="submit" size="sm" iconLeft="filter">
            Filtrlash
          </Button>
          {filtered ? (
            <Link href="/trash" className="text-sm text-link hover:underline">
              Tozalash
            </Link>
          ) : null}
        </div>
      </form>

      {list.items.length ? (
        <>
          <Table caption="Savatdagi yozuvlar" columns={columns} rows={list.items} getRowId={(r) => r.key} />
          {list.total > list.size ? <Pagination page={list.page} size={list.size} total={list.total} /> : null}
        </>
      ) : (
        <EmptyState
          variant={filtered ? "no-results" : "empty"}
          icon="trash"
          title={filtered ? "Filtr bo'yicha yozuv topilmadi" : "Savat bo'sh"}
          description={filtered ? undefined : "O'chirilgan tashrif, fayl, dalil yoki yozuvlar shu yerda saqlanadi va tiklanishi mumkin."}
        />
      )}
    </div>
  );
}
