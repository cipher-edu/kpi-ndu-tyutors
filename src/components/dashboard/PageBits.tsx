import { Badge, formatDateTime, Skeleton, SkeletonCard, SkeletonTable, StatGrid, TZ } from "@/components/ui";

const STALE_MS = 48 * 3600_000;

function hhmm(d: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}
function dayKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/**
 * Sarlavha meta qatori (dashboard-monitoring §1.3): "Ma'lumot holati: HEMIS, oxirgi sinxron HH:MM".
 * Bugun bo'lmasa — sana bilan; > 48 soat → "Eskirgan" nishoni; hech qachon sinxronlanmagan → "hali sinxronlanmagan".
 * `asOf` — `load()` / `lastSync()` qaytargan oxirgi muvaffaqiyatli HEMIS sinxroni (ISO).
 */
export function DataMeta({ asOf, children }: { asOf: string | null; children?: React.ReactNode }) {
  const d = asOf ? new Date(asOf) : null;
  const valid = d != null && !Number.isNaN(d.getTime());
  const now = new Date();
  const when = valid ? (dayKey(d) === dayKey(now) ? hhmm(d) : formatDateTime(d)) : null;
  const stale = valid && now.getTime() - d.getTime() > STALE_MS;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {children}
      <span className="te-num" title={valid ? `Oxirgi muvaffaqiyatli HEMIS sinxroni: ${formatDateTime(d)}` : undefined}>
        Ma&apos;lumot holati: HEMIS, {when ? `oxirgi sinxron ${when}` : "hali sinxronlanmagan"}
      </span>
      {stale ? (
        <Badge tone="warning" size="sm" title="Oxirgi sinxron 48 soatdan eski — raqamlar joriy holatni aks ettirmasligi mumkin">
          Eskirgan
        </Badge>
      ) : null}
    </span>
  );
}

/** `loading.tsx` uchun umumiy skelet: sarlavha + kartalar + jadval (UX §3.2). */
export function ListPageSkeleton({ cards = 4, rows = 8 }: { cards?: number; rows?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="flex flex-col gap-2">
        <Skeleton width={220} height={28} />
        <Skeleton width={320} height={14} />
      </div>
      {cards ? (
        <StatGrid>
          {Array.from({ length: cards }, (_, i) => (
            <SkeletonCard key={i} />
          ))}
        </StatGrid>
      ) : null}
      <SkeletonTable rows={rows} columns={6} />
    </div>
  );
}
