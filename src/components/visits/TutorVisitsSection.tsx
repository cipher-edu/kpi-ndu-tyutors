import Link from "next/link";
import { cn, controlClasses, formatNumber, formatPercent, LinkTabs, StatCard, StatGrid } from "@/components/ui";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { Pagination } from "@/components/tutors/Pagination";
import { NormProgress } from "./NormProgress";
import { TutorVisitsTable } from "./TutorVisitsTable";
import type { TutorVisitsData } from "./tutorVisits.server";

/** D-124: tyutor sahifasi → "Tashriflari" bo'limi (Server Component). Modal — sahifa `?visit=` bo'yicha alohida chizadi. */
export function TutorVisitsSection({ data: d, path, sp }: { data: TutorVisitsData; path: string; sp: SearchParams }) {
  const base = { ...sp, visit: undefined };
  const t = d.norm?.totals;
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  return (
    <section className="flex flex-col gap-4" aria-labelledby="sec-visits" data-testid="tutor-visits">
      <h2 id="sec-visits" className="sr-only">
        Tashriflari
      </h2>
      <StatGrid className="xl:grid-cols-3">
        <StatCard label="Chorakdagi tashriflar" value={d.quarterVisits == null ? "—" : formatNumber(d.quarterVisits)} unit={d.statQuarter?.name ?? "chorak aniqlanmagan"} icon="mapPin" />
        <StatCard
          label="Norma bajarilishi"
          value={t?.pct == null ? "—" : formatPercent(t.pct)}
          unit={t ? `${formatNumber(t.num)}/${formatNumber(t.den)} tashrif · qolgan ${formatNumber(t.remaining)} talaba` : "chorak normasi yo'q"}
          icon="checkCircle"
          tone={t?.pct == null ? "neutral" : t.pct >= (d.norm?.settings.fullThresholdPct ?? 80) ? "success" : "warning"}
        />
        <StatCard
          label="Ko'rib chiqish kerak"
          value={formatNumber(d.pendingAll)}
          unit="barcha davr"
          icon="clipboardCheck"
          tone={d.pendingAll ? "warning" : "neutral"}
          href={hrefWith(path, {}, { tab: "visits", status: "pending" })}
        />
      </StatGrid>

      {d.norm && d.statQuarter ? (
        <details className="rounded-card border border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-fg">{`Talabalar kesimida norma — ${d.statQuarter.name}`}</summary>
          <div className="pt-3">
            <NormProgress data={d.norm} onlyRemaining={sp.norm === "remaining"} remainingHref={hrefWith(path, base, { norm: "remaining" })} allHref={hrefWith(path, base, { norm: undefined })} />
          </div>
        </details>
      ) : null}

      <LinkTabs
        aria-label="Tasdiqlash holati"
        value={d.status}
        items={[
          { id: "all", label: `Hammasi (${formatNumber(d.counts.all)})`, href: hrefWith(path, base, { status: undefined, page: undefined }) },
          { id: "pending", label: `Ko'rib chiqish kerak (${formatNumber(d.counts.pending)})`, href: hrefWith(path, base, { status: "pending", page: undefined }) },
          { id: "approved", label: `Qabul qilingan (${formatNumber(d.counts.approved)})`, href: hrefWith(path, base, { status: "approved", page: undefined }) },
          { id: "rejected", label: `Rad etilgan (${formatNumber(d.counts.rejected)})`, href: hrefWith(path, base, { status: "rejected", page: undefined }) },
        ]}
      />

      {/* GET forma (JS'siz): talaba qidiruvi + chorak; tab/holat saqlanadi. */}
      <form method="get" action={path} role="search" aria-label="Tashriflarni filtrlash" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="visits" />
        {d.status !== "all" ? <input type="hidden" name="status" value={d.status} /> : null}
        <label className="flex w-full flex-col gap-1 text-xs text-muted sm:w-72">
          Talaba F.I.O.
          <input type="search" name="q" defaultValue={typeof sp.q === "string" ? sp.q : ""} placeholder="Masalan: Karimov" className={sel} />
        </label>
        <label className="flex w-full flex-col gap-1 text-xs text-muted sm:w-56">
          Chorak
          <select name="quarter" defaultValue={typeof sp.quarter === "string" ? sp.quarter : ""} className={sel}>
            <option value="">Barcha davr</option>
            {d.quarters.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover">
          Qo&apos;llash
        </button>
        {d.filtered ? (
          <Link href={hrefWith(path, {}, { tab: "visits", status: d.status === "all" ? undefined : d.status })} className="h-9 px-3 py-2 text-sm text-muted hover:text-fg">
            Tozalash
          </Link>
        ) : null}
      </form>

      <div className="flex flex-col gap-2">
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <TutorVisitsTable rows={d.items} filtered={d.filtered || d.status !== "all"} acts={d.acts} />
        </div>
        {d.total > 0 ? <Pagination path={path} sp={base} page={d.page} size={d.size} total={d.total} /> : null}
      </div>
    </section>
  );
}
