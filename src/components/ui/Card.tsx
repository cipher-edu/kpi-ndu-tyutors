import Link from "next/link";
import { cn } from "./cn";
import { formatNumber } from "./format";
import { Icon, type IconName } from "./icons";
import { Skeleton } from "./Skeleton";

/*
 * Karta (DESIGN §7.2): `bg-surface border border-line rounded-card`; sarlavha chizig'i — chapda nom, o'ngda kichik pill amal.
 * Server Component (hook yo'q).
 */

export type CardProps = {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  /** O'ng yuqori amallar — `Button size="xs" shape="pill"` */
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  padding?: "none" | "sm" | "md";
  as?: "section" | "div" | "article";
  /** Sarlavha darajasi (sahifa ierarxiyasi uchun), standart h2 */
  headingLevel?: 2 | 3 | 4;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
  id?: string;
  "aria-busy"?: boolean;
};

const pad = { none: "", sm: "p-3 md:p-4", md: "p-4 md:p-5" } as const;

export function Card({ title, subtitle, eyebrow, actions, footer, padding = "md", as: As = "section", headingLevel = 2, className, bodyClassName, children, ...rest }: CardProps) {
  const H = `h${headingLevel}` as "h2";
  const hasHeader = Boolean(title || subtitle || eyebrow || actions);
  return (
    <As className={cn("min-w-0 rounded-card border border-line bg-surface text-fg shadow-card", className)} {...rest}>
      {hasHeader ? (
        <header className={cn("flex items-start justify-between gap-3", padding === "none" ? "px-4 pt-4 md:px-5" : "px-4 pt-4 md:px-5 md:pt-5")}>
          <div className="min-w-0">
            {eyebrow ? <p className="text-2xs font-medium uppercase tracking-wide text-subtle">{eyebrow}</p> : null}
            {title ? <H className="truncate text-lg font-semibold" title={typeof title === "string" ? title : undefined}>{title}</H> : null}
            {subtitle ? <p className="mt-0.5 text-sm text-muted">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn(pad[padding], hasHeader && padding !== "none" && "pt-3 md:pt-4", hasHeader && padding === "none" && "mt-3", bodyClassName)}>{children}</div>
      {footer ? <footer className="rounded-b-card border-t border-line bg-surface-2 px-4 py-3 md:px-5">{footer}</footer> : null}
    </As>
  );
}

export type StatTone = "primary" | "success" | "warning" | "danger" | "info" | "violet" | "neutral";
const toneBg: Record<StatTone, string> = {
  primary: "bg-primary-soft text-primary-soft-fg",
  success: "bg-success-soft text-success-fg",
  warning: "bg-warning-soft text-warning-fg",
  danger: "bg-danger-soft text-danger-fg",
  info: "bg-info-soft text-info-fg",
  violet: "bg-violet-soft text-violet-fg",
  neutral: "bg-neutral-soft text-neutral-fg",
};

export type StatCardProps = {
  label: React.ReactNode;
  /** Formatlangan qiymat (`formatNumber`) */
  value: React.ReactNode;
  unit?: React.ReactNode;
  icon?: IconName;
  tone?: StatTone;
  /** Foiz o'zgarish (+/-) */
  delta?: number;
  deltaLabel?: React.ReactNode;
  /** O'sish yomon bo'lsa (masalan qarzdorlar) */
  deltaInverse?: boolean;
  split?: { label: React.ReactNode; value: React.ReactNode }[];
  href?: string;
  loading?: boolean;
  className?: string;
};

/** KPI kartasi (tyutor.hemis uslubi): "Jami talabalar 12 480 · qiz 7 210 · o'g'il 5 270". */
export function StatCard({ label, value, unit, icon, tone = "primary", delta, deltaLabel, deltaInverse, split, href, loading, className }: StatCardProps) {
  const good = delta == null ? null : deltaInverse ? delta < 0 : delta >= 0;
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{label}</p>
        {icon ? (
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", toneBg[tone])}>
            <Icon name={icon} size={18} />
          </span>
        ) : null}
      </div>
      {loading ? (
        <Skeleton width="50%" height={28} className="mt-2" />
      ) : (
        <p className="te-num mt-1 text-3xl font-semibold text-fg">
          {value}
          {unit ? <span className="ml-1 text-base font-medium text-muted">{unit}</span> : null}
        </p>
      )}
      {delta != null && !loading ? (
        <p className={cn("te-num mt-1 inline-flex items-center gap-1 text-xs font-medium", good ? "text-success-fg" : "text-danger-fg")}>
          <Icon name={delta >= 0 ? "arrowUp" : "arrowDown"} size={12} />
          {formatNumber(Math.abs(delta), { maximumFractionDigits: 1 })}%
          {deltaLabel ? <span className="font-normal text-subtle">{deltaLabel}</span> : null}
        </p>
      ) : null}
      {split?.length && !loading ? (
        <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line-subtle pt-2.5 text-xs">
          {split.map((s, i) => (
            <div key={i} className="flex items-baseline gap-1.5">
              <dt className="text-subtle">{s.label}</dt>
              <dd className="te-num font-semibold text-fg">{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
  const cls = cn("block rounded-card border border-line bg-surface p-4 shadow-card md:p-5", href && "transition-colors hover:border-line-strong", className);
  return href ? (
    <Link href={href} className={cls} aria-busy={loading || undefined}>
      {body}
    </Link>
  ) : (
    <div className={cls} aria-busy={loading || undefined}>
      {body}
    </div>
  );
}

/** 4 ustunli kartalar qatori (DESIGN §7.2). */
export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-4", className)}>{children}</div>;
}
