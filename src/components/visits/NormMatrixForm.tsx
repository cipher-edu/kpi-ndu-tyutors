"use client";

import { useMemo, useState } from "react";
import { Button, cn, controlClasses } from "@/components/ui";

/*
 * D-120: kategoriya × chorak normalar matritsasi (Sozlamalar → Tashrif normalari). Har katak — talabaga chorakda majburiy
 * tashriflar soni (0..10) va "faqat joyida" (onlayn hisoblanmaydi). "Barcha choraklarga nusxalash" — qatordagi birinchi ochiq
 * chorak qiymatini qolgan ochiq choraklarga. Yopilgan/arxiv choraklar — faqat o'qish. Saqlash — Server Action (JSON).
 */

export type MatrixQuarter = { id: string; no: number; name: string; locked: boolean; status: string };
export type MatrixCategory = { id: string; name: string; active: boolean };
type Cell = { count: number; offline: boolean; saved: boolean };

export function NormMatrixForm({
  action,
  year,
  quarters,
  categories,
  initial,
}: {
  action: (form: FormData) => Promise<void>;
  year: string;
  quarters: MatrixQuarter[];
  categories: MatrixCategory[];
  initial: Record<string, Record<string, { count: number; offline: boolean }>>;
}) {
  const start = useMemo(() => {
    const m: Record<string, Cell> = {};
    for (const c of categories)
      for (const q of quarters) {
        const v = initial[q.id]?.[c.id];
        m[`${c.id}:${q.id}`] = v ? { ...v, saved: true } : { count: 0, offline: true, saved: false };
      }
    return m;
  }, [categories, quarters, initial]);
  const [cells, setCells] = useState(start);
  const [pending, setPending] = useState(false);
  const set = (k: string, patch: Partial<Cell>) => setCells((cur) => ({ ...cur, [k]: { ...cur[k], ...patch } }));
  const open = quarters.filter((q) => !q.locked);
  const copyRow = (catId: string) => {
    const src = open[0];
    if (!src) return;
    const v = cells[`${catId}:${src.id}`];
    setCells((cur) => {
      const next = { ...cur };
      for (const q of open) next[`${catId}:${q.id}`] = { ...next[`${catId}:${q.id}`], count: v.count, offline: v.offline };
      return next;
    });
  };
  const payload = JSON.stringify(
    Object.entries(cells)
      .filter(([k]) => open.some((q) => k.endsWith(`:${q.id}`)))
      .map(([k, v]) => {
        const [categoryId, periodId] = k.split(":");
        return { categoryId, periodId, count: Math.max(0, Math.min(10, Math.trunc(v.count) || 0)), offline: v.offline };
      }),
  );

  if (!quarters.length) return <p className="m-0 text-sm text-muted">Bu o&apos;quv yilida chorak davrlari yo&apos;q — avval KPI → Davrlar bo&apos;limida choraklarni yarating.</p>;

  return (
    <form
      action={async (f) => {
        setPending(true);
        try {
          await action(f);
        } finally {
          setPending(false);
        }
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="cells" value={payload} />
      <div className="relative overflow-x-auto rounded-card border border-line">
        <table className="w-full min-w-[640px] border-collapse text-sm" data-testid="norm-matrix">
          <caption className="sr-only">Tashrif normalari: kategoriya × chorak</caption>
          <thead>
            <tr className="bg-surface-2 text-left text-xs text-muted">
              <th scope="col" className="sticky left-0 z-10 bg-surface-2 px-3 py-2 font-medium">Kategoriya</th>
              {quarters.map((q) => (
                <th key={q.id} scope="col" className="px-3 py-2 font-medium">
                  <span className="block text-fg">{`${q.no}-chorak`}</span>
                  <span className="block font-normal" title={q.name}>{q.locked ? "yopilgan — o'zgarmaydi" : q.status === "draft" ? "qoralama" : "ochiq"}</span>
                </th>
              ))}
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Amal</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map((c) => (
              <tr key={c.id} className="border-t border-line-subtle">
                <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-medium text-fg">
                  {c.name}
                  {!c.active ? <span className="ml-1 text-2xs font-normal text-subtle">(nofaol)</span> : null}
                </th>
                {quarters.map((q) => {
                  const k = `${c.id}:${q.id}`;
                  const v = cells[k];
                  return (
                    <td key={q.id} className="px-3 py-2 align-top">
                      <div className="flex flex-col gap-1">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={1}
                          inputMode="numeric"
                          aria-label={`${c.name}, ${q.no}-chorak: tashriflar soni`}
                          className={cn(controlClasses, "h-8 w-16 px-2 text-sm", !v.saved && "text-subtle")}
                          value={v.count}
                          disabled={q.locked || pending}
                          onChange={(e) => set(k, { count: Math.max(0, Math.min(10, Math.trunc(Number(e.target.value)) || 0)), saved: true })}
                        />
                        <label className="inline-flex items-center gap-1 text-2xs text-muted">
                          <input type="checkbox" checked={v.offline} disabled={q.locked || pending || v.count === 0} onChange={(e) => set(k, { offline: e.target.checked })} />
                          faqat joyida
                        </label>
                      </div>
                    </td>
                  );
                })}
                <td className="px-3 py-2 align-top">
                  <button type="button" className="whitespace-nowrap text-xs text-link hover:underline disabled:opacity-50" disabled={open.length < 2 || pending} onClick={() => copyRow(c.id)}>
                    Barcha choraklarga nusxalash
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted">
        Son — talabaga shu chorakda majburiy tashriflar (0–10). 0 — norma yo&apos;q (talaba hisobga kirmaydi). &quot;Faqat joyida&quot; — onlayn tashrif hisoblanmaydi. Kulrang — hali saqlanmagan (0).
      </p>
      <div>
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={pending || !open.length}>
          Normalarni saqlash
        </Button>
      </div>
    </form>
  );
}
