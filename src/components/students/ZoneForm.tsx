"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button, cn, controlClasses } from "@/components/ui";
import type { ZoneFormState } from "@/app/(app)/students/zone-actions";

/*
 * D-120: talaba hududi (ERP belgisi). Bitta talaba — `studentId`; ommaviy — `/students` jadvalidagi `form="students-zone"`
 * checkbox'lari (`sid`). "—" — ERP belgisini olib tashlash (HEMIS qiymati amal qiladi).
 */
export const ZONE_FORM_ID = "students-zone";
type Action = (prev: ZoneFormState, form: FormData) => Promise<ZoneFormState>;

export function ZoneForm({ action, options, studentId, value, bulk = false }: { action: Action; options: { code: string; name: string }[]; studentId?: string; value?: string | null; bulk?: boolean }) {
  const [state, run, pending] = useActionState(action, null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);
  return (
    <form id={bulk ? ZONE_FORM_ID : undefined} action={run} className="flex flex-wrap items-end gap-2" data-testid={bulk ? "zone-bulk" : "zone-form"}>
      {studentId ? <input type="hidden" name="sid" value={studentId} /> : null}
      <label className="flex flex-col gap-1 text-xs text-muted">
        {bulk ? "Belgilangan talabalarga hudud" : "Hudud (ERP)"}
        <select name="zone" defaultValue={value ?? "-"} className={cn(controlClasses, "h-9 px-2.5 text-sm text-fg")}>
          <option value="-">— (HEMIS qiymati)</option>
          {options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" size="sm" variant="secondary" loading={pending} disabled={pending}>
        Saqlash
      </Button>
      {state ? <span className={cn("text-sm", state.ok ? "text-success-fg" : "text-danger-fg")}>{state.message}</span> : null}
    </form>
  );
}

export function ZoneSelectAll() {
  return (
    <input
      type="checkbox"
      aria-label="Sahifadagi barcha talabalarni belgilash"
      onChange={(e) => {
        const on = e.currentTarget.checked;
        document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${ZONE_FORM_ID}"]`).forEach((x) => (x.checked = on));
      }}
    />
  );
}
