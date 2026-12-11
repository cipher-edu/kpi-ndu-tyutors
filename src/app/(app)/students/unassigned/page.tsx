import type { Metadata } from "next";
import Link from "next/link";
import { hasPermission, requirePageUser } from "@/server/auth";
import { resolveScope } from "@/server/rbac";
import {
  FACETS,
  REASON_LABEL,
  UNASSIGNED_SORTS,
  cleanFilter,
  getUnassignedFacets,
  getUnassignedOverview,
  listUnassignedGroups,
  listUnassignedStudents,
  type FacetItem,
  type FacetKey,
  type UnassignedGroupRow,
  type UnassignedReason,
  type UnassignedRow,
  type UnassignedSort,
} from "@/server/students/unassigned";
import { Alert, Badge, EmptyState, LinkTabs, PageHeader, Pagination, StatCard, Table, cn, controlClasses, formatNumber, formatPercent, formatScore, type Column } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";

export const metadata: Metadata = { title: "Tyutorsiz talabalar" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;

const FACET_TITLE: Record<FacetKey, string> = {
  reason: "Sabab",
  faculty: "Fakultet",
  etype: "Ta'lim turi",
  eform: "Ta'lim shakli",
  course: "Kurs",
  year: "O'qishga kirgan yil",
  payment: "To'lov shakli",
  lang: "Ta'lim tili",
};
const SORT_LABEL: Record<UnassignedSort, string> = {
  name: "F.I.O. (A→Z)",
  group: "Guruh",
  faculty: "Fakultet",
  course: "Kurs",
  year: "O'qishga kirgan yil (yangi)",
  gpa_asc: "GPA (pastdan)",
  gpa_desc: "GPA (yuqoridan)",
  debt_desc: "Qarzdor fanlar (ko'p)",
  contract_debt_desc: "Kontrakt qarzi (ko'p)",
};
const REASON_TONE: Record<UnassignedReason, "warning" | "danger" | "info" | "neutral"> = {
  group_no_tutor: "warning",
  group_conflict: "danger",
  not_spread: "info",
  no_group: "neutral",
};
/** Filtr parametrlari (URL) — kesimlar + qidiruv/jins. */
const PARAMS = [...FACETS, "q", "gender", "group", "sort"] as const;

const dash = <span className="text-subtle">—</span>;
const som = (n: number) => `${formatNumber(Math.round(n))} so'm`;
const YEAR_NOTE = "O'qishga kirgan yil keyingi tungi sinxronda (00:00) HEMIS'dan yuklanadi";

function studentCols(): Column<UnassignedRow>[] {
  return [
    {
      id: "name",
      header: "F.I.O.",
      sticky: "start",
      minWidth: 220,
      cell: (r) => (
        <div className="flex flex-col">
          <Link href={`/students/${r.id}`} className="font-medium text-fg hover:text-primary hover:underline">{r.fullName}</Link>
          <span className="text-2xs text-muted">{[r.gender, r.birthYear ? `${r.birthYear}-y.t.` : null].filter(Boolean).join(" · ") || "—"}</span>
        </div>
      ),
    },
    { id: "sid", header: "Talaba ID", cell: (r) => <span className="te-num whitespace-nowrap">{r.studentIdNumber ?? "—"}</span> },
    {
      id: "fac",
      header: "Fakultet / mutaxassislik",
      minWidth: 240,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{r.faculty ?? dash}</span>
          <span className="text-2xs text-muted">{r.specialty ?? "—"}</span>
        </div>
      ),
    },
    { id: "group", header: "Guruh", cell: (r) => <span className="whitespace-nowrap">{r.group ?? dash}</span> },
    {
      id: "course",
      header: "Kurs / semestr",
      cell: (r) => (
        <div className="flex flex-col whitespace-nowrap">
          <span>{r.course ?? "—"}</span>
          <span className="text-2xs text-muted">{r.semester ?? "—"}</span>
        </div>
      ),
    },
    { id: "etype", header: "Ta'lim turi", cell: (r) => <span className="whitespace-nowrap">{r.educationType ?? "—"}</span> },
    {
      id: "eform",
      header: "Ta'lim shakli",
      cell: (r) => (r.educationForm ? <Badge tone={formTone(r.educationForm)} size="sm">{r.educationForm}</Badge> : <span className="text-subtle">—</span>),
    },
    { id: "lang", header: "Ta'lim tili", cell: (r) => <span className="whitespace-nowrap">{r.language ?? "—"}</span> },
    { id: "year", header: "Kirgan yil", align: "end", cell: (r) => (r.yearOfEnter ? <span className="te-num">{r.yearOfEnter}</span> : <span className="text-subtle" title={YEAR_NOTE}>—</span>) },
    { id: "pay", header: "To'lov", cell: (r) => <span className="whitespace-nowrap">{r.payment ?? "—"}</span> },
    {
      id: "region",
      header: "Viloyat / tuman",
      minWidth: 170,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{r.province ?? "—"}</span>
          <span className="text-2xs text-muted">{r.district ?? "—"}</span>
        </div>
      ),
    },
    {
      id: "living",
      header: "Yashash / ijtimoiy toifa",
      minWidth: 190,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{[r.accommodation, r.livingStatus].filter(Boolean).join(" · ") || "—"}</span>
          <span className="text-2xs text-muted">{r.social ?? "—"}</span>
        </div>
      ),
    },
    { id: "gpa", header: "GPA", align: "end", cell: (r) => (r.gpa == null ? <span className="text-xs text-subtle" title="HEMIS GPA'ni semestr yopilgach hisoblaydi">hisoblanmagan</span> : <span className={r.gpa < 3 ? "font-semibold text-danger" : ""}>{formatScore(r.gpa)}</span>) },
    { id: "att", header: "Davomat", align: "end", cell: (r) => (r.attendancePct == null ? <span className="text-xs text-subtle">qayd yo&apos;q</span> : <span className={r.attendancePct < 75 ? "font-semibold text-danger" : ""}>{formatPercent(r.attendancePct)}</span>) },
    { id: "debt", header: "Qarzdor fan", align: "end", cell: (r) => (r.debtSubjects == null ? dash : <span className={r.debtSubjects > 0 ? "font-semibold text-danger" : ""}>{r.debtSubjects}</span>) },
    {
      id: "contract",
      header: "Kontrakt qarzi",
      align: "end",
      minWidth: 130,
      cell: (r) =>
        r.contractAmount == null ? (
          <span className="text-xs text-subtle">{/grant/i.test(r.payment ?? "") ? "Grant" : "shartnoma yo'q"}</span>
        ) : (r.contractDebt ?? 0) > 0 ? (
          <span className="whitespace-nowrap font-semibold text-danger">{som(r.contractDebt!)}</span>
        ) : (
          <span className="text-success">To&apos;langan</span>
        ),
    },
    { id: "reason", header: "Sabab", minWidth: 160, cell: (r) => <Badge tone={REASON_TONE[r.reason]} size="sm">{REASON_LABEL[r.reason]}</Badge> },
  ];
}

function groupCols(canManage: boolean, back: string): Column<UnassignedGroupRow>[] {
  return [
    {
      id: "name",
      header: "Guruh",
      sticky: "start",
      cell: (g) => (
        <Link href={`/students/unassigned?view=students&group=${g.id}`} className="font-medium text-fg hover:text-primary hover:underline">{g.name}</Link>
      ),
    },
    {
      id: "fac",
      header: "Fakultet / mutaxassislik",
      minWidth: 260,
      cell: (g) => (
        <div className="flex flex-col">
          <span>{g.faculty ?? dash}</span>
          <span className="text-2xs text-muted">{g.specialty ?? "—"}</span>
        </div>
      ),
    },
    { id: "course", header: "Kurs", cell: (g) => <span className="whitespace-nowrap">{g.course ?? "—"}</span> },
    { id: "form", header: "Turi / shakli", minWidth: 150, cell: (g) => <span>{[g.educationType, g.educationForm].filter(Boolean).join(" · ") || "—"}</span> },
    { id: "lang", header: "Til", cell: (g) => g.language ?? "—" },
    { id: "n", header: "Tyutorsiz / jami", align: "end", cell: (g) => <span className="te-num whitespace-nowrap"><strong>{formatNumber(g.unassigned)}</strong> / {formatNumber(g.students)}</span> },
    {
      id: "reason",
      header: "Sabab",
      minWidth: 170,
      cell: (g) => (
        <div className="flex flex-col gap-0.5">
          <Badge tone={REASON_TONE[g.reason]} size="sm">{REASON_LABEL[g.reason]}</Badge>
          {g.tutors ? <span className="text-2xs text-muted">Tyutor(lar): {g.tutors}</span> : null}
        </div>
      ),
    },
    ...(canManage
      ? [
          {
            id: "act",
            header: "Amal",
            cell: (g: UnassignedGroupRow) => (
              <Link href={`/students/unassigned/assign?group=${g.id}&back=${encodeURIComponent(back)}`} className="whitespace-nowrap text-sm font-medium text-primary hover:underline">
                Tyutor biriktirish
              </Link>
            ),
          } satisfies Column<UnassignedGroupRow>,
        ]
      : []),
  ];
}

/** `/students/unassigned` — tyutorsiz faol talabalar (D-117): xulosa, kesimlar, guruhlar va talabalar ro'yxati, eksport. */
export default async function UnassignedStudentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser("students.read", "/students/unassigned");
  const sp = await searchParams;
  const view = one(sp, "view") === "groups" ? "groups" : "students";
  const raw = Object.fromEntries(PARAMS.map((k) => [k, one(sp, k)])) as Record<(typeof PARAMS)[number], string | undefined>;
  const filter = cleanFilter({ ...raw, sort: raw.sort as UnassignedSort | undefined, page: Number(one(sp, "page") ?? 1), size: Number(one(sp, "size") ?? 50) });
  const canManage = hasPermission(ctx, "tutors.manage");
  const canExport = hasPermission(ctx, "reports.export");

  const [overview, facets, list, groups, syncedAt] = await Promise.all([
    getUnassignedOverview(ctx),
    getUnassignedFacets(ctx, filter),
    view === "students" ? listUnassignedStudents(ctx, filter) : Promise.resolve(null),
    view === "groups" ? listUnassignedGroups(ctx, filter) : Promise.resolve(null),
    lastSync(PAGE_SOURCES.monitoring),
  ]);

  // Joriy filtrlar (tozalangan) → URL
  const active: [string, string][] = PARAMS.flatMap((k) => {
    const v = (filter as Record<string, unknown>)[k];
    return typeof v === "string" && v && !(k === "sort" && v === "name") ? [[k, v] as [string, string]] : [];
  });
  const href = (patch: Record<string, string | null>, v: string = view) => {
    const q = new URLSearchParams(active);
    q.set("view", v);
    for (const [k, val] of Object.entries(patch)) {
      if (val === null) q.delete(k);
      else q.set(k, val);
    }
    q.delete("page");
    return `/students/unassigned?${q}`;
  };
  const curHref = href({});
  const exportQs = new URLSearchParams(active);

  const scope = resolveScope(ctx, "students.read");
  const scopeLabel = scope.kind === "all" ? "Universitet bo'yicha" : scope.kind === "limited" && scope.facultyIds.length === 1 ? "Fakultetingiz bo'yicha" : "Ko'rish doirangizda";
  const share = overview.activeStudents ? (overview.unassigned / overview.activeStudents) * 100 : null;
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  const facetLabel = (k: FacetKey, v: string) => facets.facets[k].find((x) => x.value === v)?.label ?? (k === "reason" && v in REASON_LABEL ? REASON_LABEL[v as UnassignedReason] : v);
  const chips = active.filter(([k]) => k !== "sort");

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Yo'l" className="text-sm text-muted">
        <Link href="/students" className="hover:text-fg hover:underline">Talabalar</Link> <span aria-hidden>›</span> <span className="text-fg">Tyutorsiz talabalar</span>
      </nav>
      <PageHeader
        title="Tyutorsiz talabalar"
        description={`${scopeLabel}: faol (o'qimoqda) talabalar ichida tyutorga biriktirilmaganlar. Asosiy sabab — HEMIS'da (employee-list tutorGroups) talabaning guruhiga tyutor tayinlanmagan. Kesimni bosing — jadval filtrlanadi.`}
        meta={<DataMeta asOf={syncedAt}>{`${formatNumber(overview.unassigned)} ta tyutorsiz talaba`}</DataMeta>}
        actions={
          canExport ? (
            <span className="flex flex-wrap gap-2">
              <a href={`/api/v1/students/unassigned/export?${new URLSearchParams([...exportQs, ["format", "xlsx"]])}`} className="inline-flex h-9 items-center rounded-control bg-primary px-3 text-sm font-medium text-primary-fg hover:bg-primary-hover" download>
                Excel (XLSX)
              </a>
              <a href={`/api/v1/students/unassigned/export?${new URLSearchParams([...exportQs, ["format", "csv"]])}`} className="inline-flex h-9 items-center rounded-control border border-line bg-surface px-3 text-sm font-medium text-fg hover:bg-hover" download>
                CSV
              </a>
            </span>
          ) : undefined
        }
      />

      {one(sp, "ok") === "assigned" ? <Alert tone="success">Guruh tyutorga biriktirildi — talabalari tyutorga o&apos;tkazildi (audit yozildi).</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Tyutorsiz talabalar"
          value={formatNumber(overview.unassigned)}
          icon="alert"
          tone="warning"
          split={[{ label: "Faol talabalardan", value: share == null ? "—" : formatPercent(share) }]}
        />
        <StatCard label="Faol talabalar (jami)" value={formatNumber(overview.activeStudents)} icon="graduation" split={[{ label: "Tyutori bor", value: formatNumber(overview.activeStudents - overview.unassigned) }]} />
        <StatCard
          label="Tyutorsiz guruhlar"
          value={formatNumber(overview.groupsNoTutor)}
          unit={`/ ${formatNumber(overview.groupsTotal)}`}
          icon="layers"
          tone="danger"
          split={[{ label: "Ulushi", value: overview.groupsTotal ? formatPercent((overview.groupsNoTutor / overview.groupsTotal) * 100) : "—" }]}
          href={href({}, "groups")}
        />
        <StatCard label="Tyutorsiz talabasi bor guruhlar" value={formatNumber(overview.groupsWithUnassigned)} icon="users" tone="violet" href={href({}, "groups")} />
      </div>

      {facets.facets.eform.length ? (
        <section aria-labelledby="sec-eform" className="flex flex-col gap-2">
          <h2 id="sec-eform" className="text-sm font-semibold text-fg">Ta&apos;lim shakli bo&apos;yicha <span className="font-normal text-muted">(joriy filtr: {formatNumber(facets.total)} ta)</span></h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {facets.facets.eform.map((it) => (
              <StatCard
                key={it.value}
                label={it.label || "Ko'rsatilmagan"}
                value={formatNumber(it.n)}
                icon="graduation"
                tone={filter.eform === it.value ? "primary" : "neutral"}
                split={[{ label: "Ulushi", value: facets.total ? formatPercent((it.n / facets.total) * 100) : "—" }]}
                href={href({ eform: filter.eform === it.value ? null : it.value })}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="sec-reason" className="rounded-card border border-line bg-surface p-4">
        <h2 id="sec-reason" className="mb-3 text-sm font-semibold text-fg">Nega tyutorsiz? (ko&apos;rish doirangizdagi barcha tyutorsizlar)</h2>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {overview.reasons.map((r) => (
            <li key={r.reason}>
              <Link
                href={href({ reason: filter.reason === r.reason ? null : r.reason })}
                aria-current={filter.reason === r.reason ? "true" : undefined}
                className={cn("flex items-center justify-between gap-3 rounded-control border px-3 py-2 text-sm hover:bg-hover", filter.reason === r.reason ? "border-primary bg-selected" : "border-line")}
              >
                <span className="text-fg">{r.label}</span>
                <span className="te-num font-semibold">{formatNumber(r.n)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">
          Tyutor biriktirilishi uchun HEMIS&apos;da guruhga tyutor tayinlanishi kerak (keyingi sinxronda avtomatik yoyiladi) yoki administrator ERP&apos;da guruhni tyutorga qo&apos;lda biriktiradi (&quot;Guruhlar&quot; ko&apos;rinishi).
        </p>
      </section>

      {overview.unassigned > 0 && overview.yearKnown === 0 ? <Alert tone="info">{YEAR_NOTE}. Ungacha &quot;Kirgan yil&quot; ustunida &quot;—&quot; ko&apos;rsatiladi (kursdan taxminiy hisoblanmaydi).</Alert> : null}

      <section aria-labelledby="sec-facets" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sec-facets" className="text-base font-semibold text-fg">Kesimlar <span className="text-sm font-normal text-muted">(joriy filtr bo&apos;yicha: {formatNumber(facets.total)} ta)</span></h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {FACETS.filter((k) => k !== "reason").map((k) => (
            <FacetCard key={k} title={FACET_TITLE[k]} items={facets.facets[k]} total={facets.total} activeValue={(filter as Record<string, unknown>)[k] as string | undefined} link={(v) => href({ [k]: v })} clear={href({ [k]: null })} note={k === "year" && overview.yearKnown === 0 ? YEAR_NOTE : undefined} />
          ))}
        </div>
      </section>

      <form method="get" action="/students/unassigned" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Tyutorsiz talabalarni qidirish">
        <input type="hidden" name="view" value={view} />
        {active.filter(([k]) => !["q", "gender", "sort"].includes(k)).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="flex flex-col gap-1 text-xs text-muted lg:col-span-2">
          Qidiruv (F.I.O. yoki talaba ID)
          <input name="q" defaultValue={filter.q ?? ""} placeholder="Masalan: Karimova" className={sel} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Jinsi
          <select name="gender" defaultValue={filter.gender ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="11">Erkak</option>
            <option value="12">Ayol</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Saralash
          <select name="sort" defaultValue={filter.sort ?? "name"} className={sel}>
            {UNASSIGNED_SORTS.map((s) => (
              <option key={s} value={s}>{SORT_LABEL[s]}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
          <button type="submit" className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover">Qo&apos;llash</button>
          <Link href={`/students/unassigned?view=${view}`} className="rounded-control px-3 py-2 text-sm text-muted hover:text-fg">Tozalash</Link>
          {chips.map(([k, v]) => (
            <Link key={k} href={href({ [k]: null })} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-fg hover:bg-hover" aria-label={`Filtrni olib tashlash: ${k}`}>
              {(FACETS as readonly string[]).includes(k) ? `${FACET_TITLE[k as FacetKey]}: ${facetLabel(k as FacetKey, v)}` : k === "q" ? `Qidiruv: ${v}` : k === "gender" ? `Jinsi: ${v === "11" ? "Erkak" : v === "12" ? "Ayol" : v}` : k === "group" ? "Guruh tanlangan" : `${k}: ${v}`}
              <span aria-hidden>×</span>
            </Link>
          ))}
        </div>
      </form>

      <LinkTabs
        aria-label="Ko'rinish"
        value={view}
        items={[
          { id: "students", label: "Talabalar", href: href({}, "students"), count: facets.total },
          { id: "groups", label: "Guruhlar", href: href({}, "groups") },
        ]}
      />

      {view === "students" && list ? (
        list.rows.length === 0 ? (
          <div className="rounded-card border border-line bg-surface">
            <EmptyState icon="search" title={overview.unassigned === 0 ? "Tyutorsiz talaba yo'q" : "Talaba topilmadi"} description={overview.unassigned === 0 ? "Ko'rish doirangizdagi barcha faol talabalar tyutorga biriktirilgan." : "Filtrlarni o'zgartiring yoki tozalang."} />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <Table caption="Tyutorsiz talabalar ro'yxati" columns={studentCols()} rows={list.rows} getRowId={(r) => r.id} />
            </div>
            <Pagination page={list.page} size={list.size} total={list.total} />
          </div>
        )
      ) : null}

      {view === "groups" && groups ? (
        groups.length === 0 ? (
          <div className="rounded-card border border-line bg-surface">
            <EmptyState icon="search" title="Guruh topilmadi" description="Filtr bo'yicha tyutorsiz talabasi bor guruh yo'q." />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted">
              {formatNumber(groups.length)} ta guruh (tyutorsiz talabalar soni bo&apos;yicha).{" "}
              {canManage ? "\"Tyutor biriktirish\" — guruhni ERP'da qo'lda tyutorga biriktirish (audit yoziladi)." : "Tyutor biriktirish faqat administratorga ochiq."}
            </p>
            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <Table caption="Tyutorsiz guruhlar" columns={groupCols(canManage, curHref)} rows={groups} getRowId={(g) => g.id} />
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}

/** Ta'lim shakli badge rangi (HEMIS nomi bo'yicha). */
function formTone(v: string): "info" | "violet" | "warning" | "success" | "neutral" {
  const t = v.toLowerCase();
  if (t.includes("kunduzgi")) return "info";
  if (t.includes("sirtqi")) return "violet";
  if (t.includes("kechki")) return "warning";
  if (t.includes("masofa")) return "success";
  return "neutral";
}

function FacetCard({ title, items, total, activeValue, link, clear, note }: { title: string; items: FacetItem[]; total: number; activeValue?: string; link: (v: string) => string; clear: string; note?: string }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">{title}</h3>
        {activeValue ? (
          <Link href={clear} className="text-xs text-primary hover:underline">Hammasi</Link>
        ) : (
          <span className="te-num text-xs text-muted">{formatNumber(items.reduce((s, i) => s + i.n, 0))}</span>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted">Ma&apos;lumot yo&apos;q</p>
      ) : (
        <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-1">
          {items.map((i) => {
            const on = activeValue === i.value;
            return (
              <li key={i.value}>
                <Link href={on ? clear : link(i.value)} aria-current={on ? "true" : undefined} className={cn("group flex flex-col gap-0.5 rounded-control px-2 py-1 text-sm hover:bg-hover", on && "bg-selected font-medium")}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-fg" title={i.label}>{i.label}</span>
                    <span className="te-num shrink-0 text-xs text-muted">
                      {formatNumber(i.n)}
                      {total ? ` · ${formatPercent((i.n / total) * 100)}` : ""}
                    </span>
                  </span>
                  <span aria-hidden className="h-1 rounded-full bg-primary/70" style={{ width: `${Math.max(2, (i.n / max) * 100)}%` }} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {note ? <p className="text-2xs text-muted">{note}</p> : null}
    </div>
  );
}
