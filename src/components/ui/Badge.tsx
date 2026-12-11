import { cn } from "./cn";
import { Icon, type IconName } from "./icons";
import { Spinner } from "./Spinner";
import { statusDef, type StatusDomain, type StatusOf, type Tone } from "./status";

/* Badge / StatusPill (DESIGN §7.1, §2). Rang yagona belgi emas: har doim matn (+ nuqta/ikon). Server Component. */

export type BadgeVariant = "soft" | "outline" | "solid";
export type BadgeSize = "sm" | "md";

const soft: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-neutral-fg",
  primary: "bg-primary-soft text-primary-soft-fg",
  accent: "bg-accent-soft text-accent-fg",
  success: "bg-success-soft text-success-fg",
  warning: "bg-warning-soft text-warning-fg",
  danger: "bg-danger-soft text-danger-fg",
  info: "bg-info-soft text-info-fg",
  violet: "bg-violet-soft text-violet-fg",
};
const outline: Record<Tone, string> = {
  neutral: "border-neutral-line text-neutral-fg",
  primary: "border-primary-line text-primary-soft-fg",
  accent: "border-primary-line text-accent-fg",
  success: "border-success-line text-success-fg",
  warning: "border-warning-line text-warning-fg",
  danger: "border-danger-line text-danger-fg",
  info: "border-info-line text-info-fg",
  violet: "border-violet-line text-violet-fg",
};
const solid: Record<Tone, string> = {
  neutral: "bg-neutral-fg text-surface",
  primary: "bg-primary text-primary-fg",
  // accent solid matn uchun taqiqlangan (DESIGN §4) — primary'ga tushiriladi
  accent: "bg-primary text-primary-fg",
  success: "bg-success text-white dark:text-inverse",
  warning: "bg-warning text-white dark:text-inverse",
  danger: "bg-danger text-white dark:text-inverse",
  info: "bg-info text-white dark:text-inverse",
  violet: "bg-violet text-white dark:text-inverse",
};
const dotCls: Record<Tone, string> = {
  neutral: "bg-neutral-fg",
  primary: "bg-primary",
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  violet: "bg-violet",
};

export type BadgeProps = {
  tone?: Tone;
  variant?: BadgeVariant;
  size?: BadgeSize;
  icon?: IconName;
  dot?: boolean;
  className?: string;
  title?: string;
  children: React.ReactNode;
};

export function Badge({ tone = "neutral", variant = "soft", size = "md", icon, dot, className, title, children }: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium leading-none",
        size === "sm" ? "h-5 px-2 text-2xs" : "h-6 px-2.5 text-xs",
        variant === "soft" && soft[tone],
        variant === "outline" && cn("border bg-transparent", outline[tone]),
        variant === "solid" && solid[tone],
        "forced-colors:border forced-colors:border-[CanvasText]",
        className,
      )}
    >
      {dot ? <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", variant === "solid" ? "bg-current" : dotCls[tone])} /> : null}
      {icon ? <Icon name={icon} size={size === "sm" ? 11 : 12} /> : null}
      <span className="truncate" title={typeof children === "string" ? children : undefined}>
        {children}
      </span>
    </span>
  );
}

type StatusPillByDomain = { [D in StatusDomain]: { domain: D; status: StatusOf<D> | (string & {}); label?: React.ReactNode; tone?: never } }[StatusDomain];
type StatusPillCustom = { domain?: never; status?: never; label: React.ReactNode; tone: Tone };

export type StatusPillProps = (StatusPillByDomain | StatusPillCustom) & { size?: BadgeSize; className?: string; title?: string };

/** Holat nishoni: nuqta + matn; `running` → spinner. `domain`+`status` (§2) yoki `label`+`tone`. */
export function StatusPill(props: StatusPillProps) {
  const { size = "md", className, title } = props;
  const def = props.domain ? statusDef(props.domain, props.status) : { tone: props.tone, label: "", spin: false };
  const label = props.label ?? def.label;
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium leading-none",
        size === "sm" ? "h-5 px-2 text-2xs" : "h-6 px-2.5 text-xs",
        soft[def.tone],
        "forced-colors:border forced-colors:border-[CanvasText]",
        className,
      )}
    >
      {"spin" in def && def.spin ? <Spinner size={size === "sm" ? 10 : 12} /> : <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", dotCls[def.tone])} />}
      <span className="truncate" title={!title && typeof label === "string" ? label : undefined}>
        {label}
      </span>
    </span>
  );
}
