import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasPermission, requirePageUser } from "@/server/auth";
import { facultyOptions } from "@/server/monitoring";
import { TUTOR_LIST_OPTIONS, listTutors, type TutorDto } from "@/server/org/tutors";
import { parseListQuery } from "@/server/http/query";
import { Alert, Avatar, Badge, EmptyState, PageHeader, Pagination, StatCard, Table, cn, controlClasses, formatNumber, type Column } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { pendingCountsByTutor } from "@/server/visits";

export const metadata: Metadata = { title: "Tyutorlar" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;

const LOAD_LABEL: Record<TutorDto["load"], { text: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  ok: { text: "Me'yorda", tone: "success" },
  under: { text: "Me'yordan kam", tone: "warning" },
  over: { text: "Me'yordan ortiq", tone: "danger" },
};

const COLUMNS: Column<TutorDto>[] = [
  {
    id: "name",
    header: "F.I.O.",
    sticky: "start",
    minWidth: 280,
    cell: (t) => (
      <div className="flex items-center gap-3">
        <Avatar name={t.fullName} src={t.imageUrl ?? undefined} size="sm" />
        <div className="flex min-w-0 flex-col">
          <Link href={`/tutors/${t.id}`} className="truncate font-medium text-fg hover:text-primary hover:underline">{t.fullName}</Link>
          <span className="truncate text-2xs text-muted">{t.staffPositionName ?? "Tyutor"}</span>
        </div>
      </div>
    ),
  },
  { id: "faculty", header: "Fakultet", minWidth: 220, cell: (t) => t.facultyName ?? <span className="text-subtle">—</span> },
  { id: "groups", header: "Guruhlar", align: "end", cell: (t) => (t.groupCount ? formatNumber(t.groupCount) : <span className="text-subtle">0</span>) },
  {
    id: "students",
    header: "Talabalar / me'yor",
    align: "end",
    cell: (t) => (
      <span className="whitespace-nowrap">
        <span className={cn("font-medium", t.load === "over" && "text-danger")}>{formatNumber(t.studentCount)}</span>
        <span className="text-muted"> / {t.normMin}–{t.normMax}</span>
      </span>
    ),
  },
  {
    id: "load",
    header: "Yuklama",
    cell: (t) =>
      t.studentCount === 0 && t.groupCount === 0 ? (
        <Badge tone="neutral">Biriktirilmagan</Badge>
      ) : (
        <Badge tone={LOAD_LABEL[t.load].tone}>{LOAD_LABEL[t.load].text}</Badge>
      ),
  },
  { id: "hemis", header: "ERP'ga kirgan", cell: (t) => (t.erpUser ? <Badge tone="success">Ha</Badge> : <Badge tone="neutral">Hali kirmagan</Badge>) },
  { id: "kpi", header: "KPI ishtirokchisi", cell: (t) => (t.kpiParticipant ? "Ha" : <span className="text-subtle">Yo&apos;q</span>) },
];

/** D-124: "Ko'rib chiqish kerak" — tyutorning pending tashriflari (ko'ruvchi scope'i), bosilsa tyutor sahifasi → Tashriflari. */
const pendingColumn = (pending: Map<string, number>): Column<TutorDto> => ({
  id: "pending",
  header: "Ko'rib chiqish kerak",
  align: "end",
  cell: (t) => {
    const n = pending.get(t.id) ?? 0;
    return n ? (
      <Link href={`/tutors/${t.id}?tab=visits&status=pending`} className="font-semibold text-warning-fg hover:underline" aria-label={`${t.fullName}: ko'rib chiqish kerak ${n} ta tashrif`}>
        {formatNumber(n)}
      </Link>
    ) : (
      <span className="text-subtle">0</span>
    );
  },
});

/** `/tutors` — REAL tyutorlar (HEMIS sinxroni, D-62), nomlar bilan (D-66). Tyutor → o'z kabineti. */
export default async function TutorsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser("tutors.read", "/tutors");
  if (ctx.tutorId && !hasPermission(ctx, "dashboard.read")) redirect("/me");
  const sp = await searchParams;
  const faculty = one(sp, "faculty");
  const load = one(sp, "load");
  const params = new URLSearchParams();
  for (const k of ["q", "page", "size", "sort"]) {
    const v = one(sp, k);
    if (v) params.set(k, v);
  }
  if (faculty) params.set("filter[facultyId]", faculty);
  if (load && ["under", "ok", "over"].includes(load)) params.set("filter[load]", load);
  const q = parseListQuery(params, TUTOR_LIST_OPTIONS);
  const [{ items, total }, faculties, all] = await Promise.all([
    listTutors(ctx, q),
    facultyOptions(ctx, "tutors.read"),
    listTutors(ctx, parseListQuery(new URLSearchParams({ size: "200" }), TUTOR_LIST_OPTIONS)),
  ]);
  // I-QW22: "biriktirilgan" ta'rifi dashboard/monitoring bilan bir xil — kamida bitta faol talaba biriktirilgan.
  // Kartalar — faol tyutorlar (dashboard/monitoring/KPI bilan bir xil asos); nofaollar faqat ro'yxatda.
  const act = all.items.filter((t) => t.active);
  const inactive = all.total - act.length;
  const linked = act.filter((t) => t.studentCount > 0).length;
  // I-QX07: dev `login-as` hisoblari real kirish emas.
  const loggedIn = act.filter((t) => t.erpUser).length;
  const filtered = Boolean(faculty || load || one(sp, "q"));
  const over = act.filter((t) => t.load === "over").length;
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  const syncedAt = await lastSync(PAGE_SOURCES.tutors);
  const columns = hasPermission(ctx, "visits.read") ? [...COLUMNS, pendingColumn(await pendingCountsByTutor(ctx, items.map((t) => t.id)))] : COLUMNS;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Tyutorlar" description="HEMIS'dagi barcha tyutorlar: fakulteti, guruhlari, talabalari va yuklamasi." meta={<DataMeta asOf={syncedAt}>{filtered ? `${formatNumber(total)} / ${formatNumber(all.total)} ta tyutor (filtr)` : `${formatNumber(all.total)} ta tyutor`}</DataMeta>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Faol tyutorlar" value={formatNumber(act.length)} unit={inactive > 0 ? `+ ${formatNumber(inactive)} nofaol` : undefined} icon="users" />
        <StatCard label="Talabalar biriktirilgan" value={`${formatNumber(linked)} / ${formatNumber(act.length)}`} icon="graduation" tone={linked === act.length ? "success" : "warning"} />
        <StatCard label="ERP'ga kirgan" value={`${formatNumber(loggedIn)} / ${formatNumber(act.length)}`} icon="checkCircle" tone="violet" />
        <StatCard label="Me'yordan ortiq yuklama" value={formatNumber(over)} icon="alert" tone="danger" href="/tutors?load=over" />
      </div>

      {linked < act.length ? (
        <Alert tone="info">
          Tyutor ↔ guruh ↔ talaba bog&apos;lanishi tyutor HEMIS orqali ERP&apos;ga birinchi marta kirganda avtomatik yuklanadi (D-67). Hozir {formatNumber(act.length - linked)} ta faol tyutorda bog&apos;lanish yo&apos;q.
        </Alert>
      ) : null}

      <form method="get" role="search" aria-label="Tyutorlarni filtrlash" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="flex flex-col gap-1 text-xs text-muted lg:col-span-2">
          Qidiruv (F.I.O.)
          <input name="q" defaultValue={one(sp, "q") ?? ""} placeholder="Masalan: Karimov" className={sel} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Fakultet
          <select name="faculty" defaultValue={faculty ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {faculties.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Yuklama
          <select name="load" defaultValue={load ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="under">Me&apos;yordan kam</option>
            <option value="ok">Me&apos;yorda</option>
            <option value="over">Me&apos;yordan ortiq</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Saralash
          <select name="sort" defaultValue={one(sp, "sort") ?? "fullName"} className={sel}>
            <option value="fullName">F.I.O. (A→Z)</option>
            <option value="facultyName">Fakultet</option>
            <option value="-studentCount">Talabalar (ko&apos;p)</option>
            <option value="-groupCount">Guruhlar (ko&apos;p)</option>
          </select>
        </label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
          <button type="submit" className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover">Qo&apos;llash</button>
          <Link href="/tutors" className="rounded-control px-3 py-2 text-sm text-muted hover:text-fg">Tozalash</Link>
        </div>
      </form>

      {items.length === 0 ? (
        <div className="rounded-card border border-line bg-surface">
          <EmptyState icon="search" title="Tyutor topilmadi" description="Filtrlarni o'zgartiring yoki tozalang." />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="Tyutorlar ro'yxati" columns={columns} rows={items} getRowId={(t) => t.id} />
          </div>
          <Pagination page={q.page} size={q.size} total={total} />
        </div>
      )}
    </div>
  );
}
