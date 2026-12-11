"use client";

import { useMemo, useState } from "react";
import { Button, Input } from "@/components/ui";
import type { LivingOptions } from "@/server/visits";
import { LivingFieldset, type VisitFormStudent } from "./VisitForm";

/*
 * D-120: "Shu xonadondagi boshqa talabalar" — bir joyga tashrifda bir nechta talaba (≤ 10). Faqat tyutorga biriktirilganlar.
 * Taklif — bir xil manzil (HEMIS, shifrlangan — server solishtiradi) yoki koordinatasi yaqin talabalar; qidiruv bilan qo'shish.
 * GPS, vaqt, tur, natija va suratlar umumiy; yashash sharoiti tekshiruvi har talabaga alohida (ixcham akkordeon).
 * Forma maydonlari: `household` (talaba id, takrorlanadi) va `hh_<id>_living*`.
 */
export function HouseholdField({
  students,
  primaryId,
  suggestions,
  living,
  max,
  disabled,
  error,
  initial,
}: {
  students: VisitFormStudent[];
  primaryId: string;
  /** asosiy talaba id → shu xonadondagi deb taxmin qilingan talabalar. */
  suggestions: Record<string, string[]>;
  living: LivingOptions;
  max: number;
  disabled: boolean;
  error?: string;
  /** D-126: "Bugungi marshrut"dan oldindan tanlangan xonadon talabalari. */
  initial?: string[];
}) {
  const [ids, setIds] = useState<string[]>(() => (initial ?? []).slice(0, max));
  const [q, setQ] = useState("");
  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const chosen = ids.filter((id) => id !== primaryId && byId.has(id));
  const sugg = (suggestions[primaryId] ?? []).filter((id) => id !== primaryId && !chosen.includes(id) && byId.has(id));
  const needle = q.trim().toLocaleLowerCase("uz");
  const matches = needle.length >= 2 ? students.filter((s) => s.id !== primaryId && !chosen.includes(s.id) && s.fullName.toLocaleLowerCase("uz").includes(needle)).slice(0, 8) : [];
  const full = chosen.length >= max;
  const add = (id: string) => {
    if (!full) setIds((cur) => [...cur.filter((x) => x !== id), id]);
    setQ("");
  };
  const label = (s: VisitFormStudent) => `${s.fullName}${s.groupName ? ` · ${s.groupName}` : ""}`;

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3" data-testid="household" aria-describedby={error ? "visit-household-err" : undefined}>
      <legend className="px-1 text-sm font-medium text-fg">
        Shu xonadondagi boshqa talabalar <span className="text-xs font-normal text-subtle">{`(ixtiyoriy, ko'pi bilan ${max})`}</span>
      </legend>
      <p className="m-0 text-xs text-muted">Bitta joyda bir nechta talabangiz yashasa — har biriga alohida tashrif yoziladi (joylashuv, vaqt va suratlar umumiy, bir marta saqlanadi).</p>
      {!primaryId ? (
        <p className="m-0 text-xs text-subtle">Avval asosiy talabani tanlang.</p>
      ) : (
        <>
          {sugg.length ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="household-suggestions">
              <span className="text-xs text-muted">Taklif (bir xil manzil):</span>
              {sugg.map((id) => (
                <Button key={id} type="button" size="sm" variant="soft" iconLeft="plus" disabled={disabled || full} onClick={() => add(id)}>
                  {byId.get(id)!.fullName}
                </Button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <label htmlFor="household-search" className="text-xs text-muted">
              Talabani qidirish (F.I.O., kamida 2 harf)
            </label>
            <Input id="household-search" type="search" iconLeft="search" value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled || full} placeholder={full ? "Ko'pi bilan 10 ta" : "Masalan: Aliyev"} />
            {matches.length ? (
              <ul className="m-0 flex list-none flex-col rounded-control border border-line p-0" aria-label="Qidiruv natijalari">
                {matches.map((s) => (
                  <li key={s.id} className="border-t border-line-subtle first:border-t-0">
                    <button type="button" className="w-full px-3 py-2 text-left text-sm text-fg hover:bg-surface-2" onClick={() => add(s.id)}>
                      {label(s)}
                    </button>
                  </li>
                ))}
              </ul>
            ) : needle.length >= 2 ? (
              <span className="text-xs text-subtle">Topilmadi</span>
            ) : null}
          </div>
        </>
      )}
      {chosen.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Xonadondagi talabalar">
          {chosen.map((id) => {
            const s = byId.get(id)!;
            return (
              <li key={id} className="rounded-control border border-line p-2">
                <input type="hidden" name="household" value={id} />
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{label(s)}</span>
                  <button type="button" className="text-xs text-danger-fg hover:underline" disabled={disabled} onClick={() => setIds((cur) => cur.filter((x) => x !== id))} aria-label={`Olib tashlash: ${s.fullName}`}>
                    Olib tashlash
                  </button>
                </div>
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-link">Yashash sharoiti (alohida)</summary>
                  <div className="mt-2">
                    <LivingFieldset options={living} initial={null} disabled={disabled} prefix={`hh_${id}_`} legend={`Yashash joyi: ${s.fullName}`} />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? (
        <p id="visit-household-err" className="m-0 text-xs text-danger-fg" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
