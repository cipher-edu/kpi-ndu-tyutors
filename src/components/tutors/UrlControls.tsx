"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Badge, Button, Input, Select, type SelectOption } from "@/components/ui";

/*
 * URL holati (UX §1.4): filtr/qidiruv/saralash — query; o'zgarishda `page` tushiriladi.
 * VAQTINCHALIK: F1 `DataTable`/`FilterBar` (UI kit 2-qism) chiqqach shu boshqaruvlar almashtiriladi.
 */

/**
 * Hali yakunlanmagan `replace` maqsadi (modul darajasida — bir sahifadagi barcha boshqaruvlar uchun umumiy). Filtr tanlangach
 * 300 ms ichida qidiruv ham yuborilsa, `searchParams` hali eski bo'ladi — asos sifatida kutilayotgan URL olinadi (filtr yo'qolmaydi).
 */
let inflight: { path: string; qs: string; at: number } | null = null;
const INFLIGHT_MS = 5_000;

export function useUrlUpdate() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const cur = sp.toString();
  useEffect(() => {
    if (inflight && inflight.path === pathname && inflight.qs === cur) inflight = null;
  }, [pathname, cur]);
  const update = useCallback(
    (patch: Record<string, string | undefined>, opts: { keepPage?: boolean } = {}) => {
      const live = inflight && inflight.path === pathname && Date.now() - inflight.at < INFLIGHT_MS ? inflight.qs : null;
      const base = live ?? cur;
      const u = new URLSearchParams(base);
      for (const [k, v] of Object.entries(patch)) {
        if (v == null || v === "") u.delete(k);
        else u.set(k, v);
      }
      if (!opts.keepPage) u.delete("page");
      const qs = u.toString();
      // D-125 (C): URL o'zgarmasa navigatsiya YO'Q — bir xil URL'ga `replace` ham server so'rovi (va loading.tsx bilan qayta
      // mount → effekt → yana `replace`) edi.
      if (qs === base) return;
      inflight = { path: pathname, qs, at: Date.now() };
      start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [router, pathname, cur],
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
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  // Eng so'nggi `update` (ref) — effekt faqat matn o'zgarganda ishlaydi, `searchParams` o'zgarishida EMAS.
  const updateRef = useRef(update);
  useEffect(() => {
    updateRef.current = update;
  });
  // URL tashqaridan o'zgarsa (orqaga, "Tozalash", havola) — maydon URL'ga moslanadi.
  const seenUrlQ = useRef(urlQ);
  useEffect(() => {
    if (urlQ !== seenUrlQ.current) {
      seenUrlQ.current = urlQ;
      setQ(urlQ);
    }
  }, [urlQ]);

  // Qidiruv 300 ms debounce (UX §3.1). D-125 (C): avval effekt `[q, update]` ga bog'liq edi — har URL o'zgarishida (filtr,
  // sahifa) `update` yangilanib, 300 ms dan keyin `update({q})` chaqirilardi: `page` o'chirilardi (2-sahifa → 1) va bir xil URL'ga
  // `router.replace` qilinardi; dev StrictMode'da mount effekti ikki marta ishlagani uchun `first` himoyasi ham buzilardi va
  // `loading.tsx` (segment qayta mount) bilan cheksiz so'rovlar zanjiri hosil bo'lardi. Endi: faqat matn URL'dagi qiymatdan farq qilsa.
  useEffect(() => {
    const want = q.trim();
    if (want === seenUrlQ.current.trim()) return;
    const id = setTimeout(() => updateRef.current({ q: want || undefined }), 300);
    return () => clearTimeout(id);
  }, [q]);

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
