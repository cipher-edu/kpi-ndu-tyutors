"use client";

import { Badge, Select } from "@/components/ui";
import { useUrlUpdate } from "@/components/tutors/UrlControls";

type Opt = { value: string; label: string };

/**
 * Rahbariyat paneli filtrlari (D-122): o'quv yili → chorak → fakultet. Qiymatlar URL'da (`year`, `quarter`, `faculty`);
 * tanlov ko'rsatiladigan qiymat — serverda aniqlangan amaldagi davr (URL bo'sh bo'lsa ham). Yil o'zgarsa chorak tushiriladi.
 */
export function LeadershipFilters({
  years,
  year,
  quarters,
  quarter,
  faculties,
  faculty,
  lockedFaculty,
}: {
  years: Opt[];
  year: string;
  quarters: Opt[];
  quarter: string;
  faculties: Opt[];
  faculty: string;
  lockedFaculty: string | null;
}) {
  const { update, pending } = useUrlUpdate();
  return (
    <div role="search" aria-label="Panel filtrlari" aria-busy={pending || undefined} className="flex flex-wrap items-end gap-2">
      <label className="flex w-full flex-col gap-1 text-xs text-muted sm:w-56">
        O&apos;quv yili
        <Select options={years} value={year} onChange={(v) => update({ year: v || undefined, quarter: undefined })} disabled={!years.length} />
      </label>
      <label className="flex w-full flex-col gap-1 text-xs text-muted sm:w-72">
        Chorak
        <Select options={quarters} value={quarter} onChange={(v) => update({ quarter: v || undefined })} disabled={!quarters.length} />
      </label>
      {lockedFaculty ? (
        <Badge tone="neutral" icon="lock" title="Ruxsat doirasi bo'yicha qulflangan">
          Fakultet: {lockedFaculty}
        </Badge>
      ) : (
        <label className="flex w-full flex-col gap-1 text-xs text-muted sm:w-72">
          Fakultet
          <Select options={faculties} value={faculty} placeholder="Barcha fakultetlar" onChange={(v) => update({ faculty: v || undefined })} />
        </label>
      )}
    </div>
  );
}
