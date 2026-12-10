import { cn } from "./cn";

/*
 * Yuklanish holati (DESIGN §7.7, UX §3.2). `.te-skeleton` — D1 shimmer (reduced-motion'da o'chadi).
 * Skeletlar `aria-hidden`; ota konteynerga `aria-busy="true"` + sr-only "Yuklanmoqda…" qo'ying (SkeletonCard/Table o'zi qo'yadi).
 */

type Size = number | string;
const px = (v: Size | undefined) => (typeof v === "number" ? `${v}px` : v);

export type SkeletonProps = { width?: Size; height?: Size; radius?: Size; lines?: number; className?: string };

export function Skeleton({ width, height = 12, radius, lines, className }: SkeletonProps) {
  if (lines && lines > 1) {
    return (
      <span className={cn("flex flex-col gap-2", className)} aria-hidden>
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className="te-skeleton block" style={{ height: px(height), width: i === lines - 1 ? "60%" : px(width) ?? "100%", borderRadius: px(radius) }} />
        ))}
      </span>
    );
  }
  return <span aria-hidden className={cn("te-skeleton block", className)} style={{ width: px(width) ?? "100%", height: px(height), borderRadius: px(radius) }} />;
}

export function SkeletonCard({ className, label = "Yuklanmoqda…" }: { className?: string; label?: string }) {
  return (
    <div aria-busy="true" className={cn("rounded-card border border-line bg-surface p-4 md:p-5", className)}>
      <span className="te-sr-only">{label}</span>
      <Skeleton width="40%" height={12} />
      <Skeleton width="55%" height={28} className="mt-3" />
      <Skeleton width="70%" height={10} className="mt-4" />
    </div>
  );
}

export function SkeletonTable({ rows = 8, columns = 5, className, label = "Yuklanmoqda…" }: { rows?: number; columns?: number; className?: string; label?: string }) {
  return (
    <div aria-busy="true" className={cn("overflow-hidden rounded-card border border-line bg-surface", className)}>
      <span className="te-sr-only">{label}</span>
      <div className="flex gap-4 border-b border-line bg-surface-2 px-3 py-3">
        {Array.from({ length: columns }, (_, c) => (
          <Skeleton key={c} height={10} width={c === 0 ? "22%" : "12%"} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex h-[var(--te-row-h)] items-center gap-4 border-b border-line-subtle px-3 last:border-b-0">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} height={10} width={c === 0 ? "22%" : "12%"} />
          ))}
        </div>
      ))}
    </div>
  );
}
