"use client";

import { usePathname, useRouter } from "next/navigation";
import { cn, controlClasses } from "@/components/ui";

/** Davr tanlagich (`?periodId=`, `router.replace`) — §0.3. Boshqa kalitlar (`keep`) saqlanadi, sahifaga xos holat tozalanadi. */
export function PeriodSelect({ periods, value, basePath, keep }: { periods: { id: string; name: string; status: string }[]; value: string; basePath: string; keep?: Record<string, string | undefined> }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      <span className="sr-only">KPI davri</span>
      <select
        aria-label="KPI davri"
        value={value}
        onChange={(e) => {
          const sp = new URLSearchParams();
          for (const [k, v] of Object.entries(keep ?? {})) if (v) sp.set(k, v);
          sp.set("periodId", e.target.value);
          router.replace(`${pathname || basePath}?${sp.toString()}`);
        }}
        className={cn(controlClasses, "h-8 px-2 text-sm text-fg")}
      >
        {periods.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.status}
          </option>
        ))}
      </select>
    </label>
  );
}
