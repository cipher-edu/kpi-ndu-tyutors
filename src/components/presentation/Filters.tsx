"use client";

import { useState } from "react";
import { Badge, cn, Select } from "@/components/ui";
import { useUrlUpdate } from "@/components/tutors/UrlControls";

type Opt = { value: string; label: string };

/**
 * D-132 · Taqdimot filtrlari (URL): o'quv yili → chorak (chiplar) → fakultet (dekanda qulflangan) → kurs → jins; "Solishtirish" —
 * ikki fakultet (`compare=a,b`). Rejim (`mode`) va slayd raqami saqlanadi.
 */
export function PresentationFilters({
  years,
  year,
  quarters,
  quarter,
  faculties,
  faculty,
  lockedFaculty,
  courses,
  course,
  genders,
  gender,
  compare,
}: {
  years: Opt[];
  year: string;
  quarters: Opt[];
  quarter: string;
  faculties: Opt[];
  faculty: string;
  lockedFaculty: string | null;
  courses: Opt[];
  course: string;
  genders: Opt[];
  gender: string;
  compare: [string, string] | null;
}) {
  const { update, pending } = useUrlUpdate();
  const [cmpOpen, setCmpOpen] = useState(!!compare);
  const [a, setA] = useState(compare?.[0] ?? "");
  const [b, setB] = useState(compare?.[1] ?? "");
  const canCompare = faculties.length >= 2;
  const setCmp = (x: string, y: string) => {
    setA(x);
    setB(y);
    if (x && y && x !== y) update({ compare: `${x},${y}` });
  };
  return (
    <div role="search" aria-label="Taqdimot filtrlari" aria-busy={pending || undefined} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", pending && "opacity-70")}>
      <label className="flex items-center gap-1.5 text-xs text-muted">
        <span className="sr-only">O&apos;quv yili</span>
        <Select size="sm" aria-label="O'quv yili" options={years} value={year} onChange={(v) => update({ year: v || undefined, quarter: undefined })} disabled={!years.length} className="w-52" />
      </label>
      <div role="group" aria-label="Chorak" className="flex flex-wrap gap-1">
        {quarters.map((q) => (
          <button
            key={q.value}
            type="button"
            aria-pressed={q.value === quarter}
            onClick={() => update({ quarter: q.value })}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs font-medium",
              q.value === quarter ? "border-primary bg-primary-soft text-primary-soft-fg" : "border-line text-muted hover:border-line-strong hover:text-fg",
            )}
            title={q.label}
          >
            {q.label.replace(/^.*· /, "").replace(/ \(.*\)$/, "")}
          </button>
        ))}
      </div>
      {lockedFaculty ? (
        <Badge tone="neutral" icon="lock" title="Ruxsat doirasi bo'yicha qulflangan">
          Fakultet: {lockedFaculty}
        </Badge>
      ) : (
        <Select size="sm" aria-label="Fakultet" options={faculties} value={faculty} placeholder="Barcha fakultetlar" onChange={(v) => update({ faculty: v || undefined })} className="w-60" />
      )}
      <Select size="sm" aria-label="Kurs" options={courses} value={course} placeholder="Barcha kurslar" onChange={(v) => update({ course: v || undefined })} className="w-36" />
      <Select size="sm" aria-label="Jins" options={genders} value={gender} placeholder="Barcha (jins)" onChange={(v) => update({ gender: v || undefined })} className="w-36" />
      {canCompare ? (
        <>
          <button
            type="button"
            aria-pressed={cmpOpen}
            onClick={() => {
              if (cmpOpen) {
                setCmpOpen(false);
                update({ compare: undefined });
              } else setCmpOpen(true);
            }}
            className={cn("rounded-md border px-2.5 py-1 text-xs font-medium", cmpOpen ? "border-primary bg-primary-soft text-primary-soft-fg" : "border-line-strong text-fg hover:bg-hover")}
          >
            Solishtirish
          </button>
          {cmpOpen ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <Select size="sm" aria-label="Solishtirish: 1-fakultet" options={faculties} value={a} placeholder="1-fakultet" onChange={(v) => setCmp(v, b)} className="w-52" />
              <span className="text-xs text-subtle">va</span>
              <Select size="sm" aria-label="Solishtirish: 2-fakultet" options={faculties.filter((f) => f.value !== a)} value={b} placeholder="2-fakultet" onChange={(v) => setCmp(a, v)} className="w-52" />
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
