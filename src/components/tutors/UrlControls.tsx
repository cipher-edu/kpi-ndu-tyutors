"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Badge, Button, Input, Select, type SelectOption } from "@/components/ui";

/*
 * URL holati (UX §1.4): filtr/qidiruv/saralash — query; o'zgarishda `page` tushiriladi.
 * VAQTINCHALIK: F1 `DataTable`/`FilterBar` (UI kit 2-qism) chiqqach shu boshqaruvlar almashtiriladi.
 */

export function useUrlUpdate() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const update = useCallback(
    (patch: Record<string, string | undefined>, opts: { keepPage?: boolean } = {}) => {
      const u = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v == null || v === "") u.delete(k);
        else u.set(k, v);
      }
      if (!opts.keepPage) u.delete("page");
      const qs = u.toString();
      start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [router, pathname, sp],
  );
  return { update, pending, params: sp };
}

export type FilterField = {
  key: string;
  label: string;
  options: SelectOption[];
  /** Qulflangan (dekan — o'z fakulteti) */
  lockedLabel?: string;
};

export function FilterBar({ search, fields, idBase }: { search?: { placeholder: string }; fields: FilterField[]; idBase: string }) {
  const { update, pending, params } = useUrlUpdate();
  const [q, setQ] = useState(params.get("q") ?? "");
  const first = useRef(true);

  // Qidiruv 300 ms debounce (UX §3.1).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => update({ q: q.trim() || undefined }), 300);
    return () => clearTimeout(id);
  }, [q, update]);

  const active = fields.some((f) => !f.lockedLabel && params.get(f.key)) || Boolean(params.get("q"));

  return (
    <div role="search" aria-busy={pending || undefined} className="flex flex-wrap items-end gap-2">
      {search ? (
        <div className="w-full sm:w-72">
          <label htmlFor={`${idBase}-q`} className="sr-only">
            {search.placeholder}
          </label>
          <Input id={`${idBase}-q`} type="search" iconLeft="search" placeholder={search.placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      ) : null}
      {fields.map((f) =>
        f.lockedLabel ? (
          <Badge key={f.key} tone="neutral" icon="lock" title="Scope bo'yicha qulflangan">
            {f.label}: {f.lockedLabel}
          </Badge>
        ) : (
          <div key={f.key} className="w-full sm:w-48">
            <label htmlFor={`${idBase}-${f.key}`} className="sr-only">
              {f.label}
            </label>
            <Select id={`${idBase}-${f.key}`} options={f.options} placeholder={`${f.label}: hammasi`} value={params.get(f.key) ?? ""} onChange={(v) => update({ [f.key]: v || undefined })} />
          </div>
        ),
      )}
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          iconLeft="x"
          onClick={() => {
            setQ("");
            update(Object.fromEntries([["q", undefined], ...fields.filter((f) => !f.lockedLabel).map((f) => [f.key, undefined])]));
          }}
        >
          Tozalash
        </Button>
      ) : null}
    </div>
  );
}
