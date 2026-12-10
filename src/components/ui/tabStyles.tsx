import { cn } from "./cn";
import { formatNumber } from "./format";

/* Tabs / LinkTabs umumiy klasslari — client direktivasiz (server LinkTabs ham ishlatadi). */

export function tabClasses(variant: "line" | "pill", size: "sm" | "md", selected: boolean): string {
  return cn(
    "te-focus-inset relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium transition-colors disabled:opacity-40",
    size === "sm" ? "text-xs" : "text-sm",
    variant === "line"
      ? cn("-mb-px border-b-2 px-3", size === "sm" ? "h-8" : "h-10", selected ? "border-primary text-fg" : "border-transparent text-muted hover:text-fg")
      : cn("rounded-full px-3", size === "sm" ? "h-6" : "h-7", selected ? "bg-surface text-fg shadow-xs" : "text-muted hover:text-fg"),
  );
}

export function tabListClasses(variant: "line" | "pill", overflow: "scroll" | "wrap"): string {
  return cn(
    variant === "line" ? "flex gap-1 border-b border-line" : "inline-flex gap-1 rounded-full bg-sunken p-1",
    overflow === "scroll" ? "te-scroll max-w-full overflow-x-auto" : "flex-wrap",
  );
}

export function TabCount({ count, selected }: { count: number; selected: boolean }) {
  return (
    <span className={cn("te-num rounded-full px-1.5 text-2xs leading-4", selected ? "bg-primary-soft text-primary-soft-fg" : "bg-neutral-soft text-neutral-fg")}>
      {formatNumber(count)}
    </span>
  );
}
