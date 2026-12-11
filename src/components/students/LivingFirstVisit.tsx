"use client";

import { Select } from "@/components/ui";

/**
 * D-125: tashrif formasida (talabaning yashash nuqtasi hali yo'q — birinchi tashrif) — tashrif GPS nuqtasini talabaning
 * yashash manzili sifatida saqlash. Nuqta FAQAT shu tashrif GPS'idan (≤ 100 m) olinadi; server tashrif yaratilgach nusxalaydi.
 */
export function LivingFirstVisit({ accommodation, disabled }: { accommodation: { code: string; name: string }[]; disabled?: boolean }) {
  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-lg border border-line p-3" data-testid="living-first-visit">
      <legend className="px-1 text-sm font-medium text-fg">
        Yashash joyi <span className="text-xs font-normal text-subtle">(talabaning xarita nuqtasi hali yo&apos;q)</span>
      </legend>
      <label className="flex items-start gap-2 text-sm text-fg">
        <input type="checkbox" name="livingAdopt" defaultChecked disabled={disabled} className="mt-1" />
        <span>
          Tashrif joyini talabaning yashash manzili sifatida saqlash
          <span className="block text-xs text-muted">Faqat talaba yashaydigan joyda turgan bo&apos;lsangiz belgilang. Nuqta shu tashrifning GPS&apos;idan (aniqlik ≤ 100 m) olinadi.</span>
        </span>
      </label>
      <label className="flex max-w-sm flex-col gap-1 text-xs text-muted">
        Yashash turi (ixtiyoriy)
        <Select name="livingAdoptAcc" options={accommodation.map((o) => ({ value: o.code, label: o.name }))} placeholder="O'zgarmagan" defaultValue="" disabled={disabled} />
      </label>
    </fieldset>
  );
}
