import Link from "next/link";
import { Badge, ButtonLink, EmptyState, formatDate, type Tone } from "@/components/ui";
import { kpiCategory } from "@/components/ui/kpi";
import type { KpiPeriodDto } from "@/server/kpi/model";
import { PeriodSelect } from "./PeriodSelect";

/*
 * K1 · KPI sahifalari uchun umumiy bo'laklar (server-xavfsiz). Holatlar katalogi — docs/pages/kpi.md §0.4.
 */

export const PERIOD_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Qoralama", tone: "neutral" },
  open: { label: "Ochiq", tone: "success" },
  review: { label: "Ko'rib chiqish", tone: "warning" },
  closed: { label: "Yopilgan", tone: "neutral" },
  archived: { label: "Arxiv", tone: "neutral" },
};

export const SUB_STATUS_TONE: Record<string, Tone> = {
  draft: "neutral",
  submitted: "info",
  in_review: "violet",
  returned: "warning",
  approved: "success",
  rejected: "danger",
};

export const KIND_LABEL: Record<string, string> = {
  auto_metric: "Avtomatik",
  range: "Dalil (qiymat)",
  manual_scale: "Baholovchi qo'yadi",
  boolean: "Dalil (ha/yo'q)",
  quantity_capped: "Dalil (soni)",
  survey: "So'rovnoma",
  competitive: "Raqobat (B)",
};

export function PeriodStatusPill({ status }: { status: string }) {
  const s = PERIOD_STATUS[status] ?? { label: status, tone: "neutral" as Tone };
  return (
    <Badge tone={s.tone} dot size="sm">
      {s.label}
    </Badge>
  );
}

export function CategoryBadge({ code, label, forced }: { code: string | null; label?: string; forced?: boolean }) {
  const c = kpiCategory(code ?? "not_evaluated");
  const tone: Tone = c.tier === "top" ? "success" : c.tier === "good" ? "primary" : c.tier === "mid" ? "warning" : c.tier === "low" ? "danger" : "neutral";
  return (
    <Badge tone={tone} icon={forced ? "lock" : c.icon} size="sm" title={forced ? "Chegaraviy talab buzilgan — toifa majburan eng past" : undefined}>
      {label ?? c.label}
      {forced ? " (majburiy)" : ""}
    </Badge>
  );
}

export function periodRange(p: KpiPeriodDto): string {
  return `${formatDate(p.startsOn)} – ${formatDate(p.endsOn)}`;
}

/** Sarlavha meta: davr tanlagich + holat + oraliq. */
export function PeriodMeta({ periods, period, basePath, keep }: { periods: KpiPeriodDto[]; period: KpiPeriodDto | null; basePath: string; keep?: Record<string, string | undefined> }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {periods.length > 0 ? <PeriodSelect periods={periods.map((p) => ({ id: p.id, name: p.name, status: PERIOD_STATUS[p.status]?.label ?? p.status }))} value={period?.id ?? ""} basePath={basePath} keep={keep} /> : null}
      {period ? <PeriodStatusPill status={period.status} /> : null}
      {period ? <span className="te-num text-xs text-muted">{periodRange(period)}</span> : null}
    </span>
  );
}

/** "Sozlanmagan" holati — faol model/davr yo'q (K2 sahifalariga havola). */
export function KpiNotConfigured({ reason, message, canManage }: { reason: "no_period" | "no_model"; message: string; canManage: { models: boolean; periods: boolean } }) {
  return (
    <EmptyState
      variant="empty"
      icon="layers"
      title={reason === "no_period" ? "Sozlanmagan: KPI davri yo'q" : "Sozlanmagan: KPI modeli biriktirilmagan"}
      description={
        <>
          {message} Natijalar faqat real ma&apos;lumotdan hisoblanadi — davr ochilib, unga A-blok (vazirlik nizomi, 100 ball) modeli
          biriktirilgach shu yerda paydo bo&apos;ladi.
          {!canManage.models && !canManage.periods ? " Sozlash — administrator vazifasi." : null}
        </>
      }
      action={
        canManage.models || canManage.periods ? (
          <span className="flex flex-wrap justify-center gap-2">
            {canManage.models ? (
              <ButtonLink href="/kpi/models" variant="primary" iconLeft="layers">
                KPI modellari
              </ButtonLink>
            ) : null}
            {canManage.periods ? (
              <ButtonLink href="/kpi/periods" variant="secondary" iconLeft="calendar">
                KPI davrlari
              </ButtonLink>
            ) : null}
          </span>
        ) : undefined
      }
    />
  );
}

export function Forbidden({ text }: { text?: string }) {
  return <EmptyState variant="forbidden" title="Bu bo'limga kirish huquqingiz yo'q" description={text ?? "Kerak bo'lsa administratorga murojaat qiling."} />;
}

/** Query string yig'uvchi (bo'sh qiymatlar tashlanadi). */
export function href(base: string, q: Record<string, string | number | null | undefined | false>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== null && v !== undefined && v !== false && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

export function TutorLink({ hrefTo, name }: { hrefTo: string; name: string }) {
  return (
    <Link href={hrefTo} scroll={false} className="font-medium text-fg hover:text-primary hover:underline">
      {name}
    </Link>
  );
}

export type SP = Record<string, string | string[] | undefined>;
export const one = (sp: SP, k: string): string | undefined => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) || undefined;
};
