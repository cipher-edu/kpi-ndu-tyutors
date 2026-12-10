import { cn } from "./cn";
import { formatNumber } from "./format";
import { Icon, type IconName } from "./icons";
import type { Tone } from "./status";

/*
 * Chip (pill toggle, `aria-pressed`) va FilterChips (`role="group"`) — DESIGN §7.5.
 * Hook'siz; holat ota komponentda (URL query — UX §1.4).
 */

const toneDot: Partial<Record<Tone, string>> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  violet: "bg-violet",
  primary: "bg-primary",
};

export type ChipProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  selected?: boolean;
  count?: number;
  tone?: Tone;
  icon?: IconName;
  /** Olib tashlanadigan chip (faol filtr) — bosilsa olib tashlanadi */
  removable?: boolean;
  size?: "sm" | "md";
  children: React.ReactNode;
  ref?: React.Ref<HTMLButtonElement>;
};

export function Chip({ selected, count, tone, icon, removable, size = "md", className, children, type = "button", ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={removable ? undefined : !!selected}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-medium transition-colors duration-[var(--te-dur-fast)] disabled:opacity-55",
        size === "sm" ? "h-6 px-2.5 text-xs" : "h-[var(--te-h-sm)] px-3 text-sm",
        selected ? "border-primary-line bg-primary-soft text-primary-soft-fg" : "border-line bg-surface text-muted hover:bg-hover hover:text-fg",
        className,
      )}
      {...rest}
    >
      {selected && !removable ? <Icon name="check" size={13} /> : tone && toneDot[tone] ? <span aria-hidden className={cn("size-1.5 rounded-full", toneDot[tone])} /> : null}
      {icon ? <Icon name={icon} size={13} /> : null}
      {children}
      {count != null ? <span className="te-num text-xs text-subtle">{formatNumber(count)}</span> : null}
      {removable ? <Icon name="x" size={12} /> : null}
    </button>
  );
}

export type FilterChipOption = { value: string; label: string; count?: number; tone?: Tone };

export type FilterChipsProps = {
  options: FilterChipOption[];
  value: string[];
  onChange: (value: string[]) => void;
  multiple?: boolean;
  /** "Hammasi" chipi (bo'sh tanlov) */
  allLabel?: string;
  /** Guruh nomi (screen reader) */
  label: string;
  size?: "sm" | "md";
  className?: string;
};

export function FilterChips({ options, value, onChange, multiple = true, allLabel, label, size, className }: FilterChipsProps) {
  const toggle = (v: string) => {
    const on = value.includes(v);
    if (multiple) onChange(on ? value.filter((x) => x !== v) : [...value, v]);
    else onChange(on ? [] : [v]);
  };
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {allLabel ? (
        <Chip size={size} selected={value.length === 0} onClick={() => onChange([])}>
          {allLabel}
        </Chip>
      ) : null}
      {options.map((o) => (
        <Chip key={o.value} size={size} selected={value.includes(o.value)} count={o.count} tone={o.tone} onClick={() => toggle(o.value)}>
          {o.label}
        </Chip>
      ))}
    </div>
  );
}
