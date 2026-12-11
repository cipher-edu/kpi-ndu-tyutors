"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/components/ui";
import type { LivingFormState, LivingSensitive } from "@/app/(app)/students/[id]/living-actions";

/** D-125: manzil / uy egasi telefoni / nuqta koordinatasi — faqat `students.read_sensitive`, har ko'rish audit. */
export function LivingReveal({ studentId, reveal }: { studentId: string; reveal: (id: string) => Promise<LivingSensitive> }) {
  const [data, setData] = useState<LivingSensitive | null>(null);
  const [pending, start] = useTransition();
  if (data && !("error" in data)) {
    const g = data.geo;
    return (
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3" data-testid="living-sensitive">
        <div>
          <dt className="text-2xs uppercase tracking-wide text-subtle">Manzil</dt>
          <dd className="text-fg">{data.address ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-2xs uppercase tracking-wide text-subtle">Uy egasi telefoni</dt>
          <dd className="te-num text-fg">{data.landlordPhone ? <a href={`tel:${data.landlordPhone}`} className="text-link hover:underline">{data.landlordPhone}</a> : "—"}</dd>
        </div>
        <div>
          <dt className="text-2xs uppercase tracking-wide text-subtle">Nuqta</dt>
          <dd className="te-num text-fg">
            {g ? (
              <a href={`https://yandex.uz/maps/?pt=${g.lng},${g.lat}&z=17&l=map`} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">
                {g.lat.toFixed(6)}, {g.lng.toFixed(6)} ↗
              </a>
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="secondary" iconLeft="eye" loading={pending} onClick={() => start(async () => setData(await reveal(studentId)))} data-testid="living-reveal">
        Manzil va telefonni ko&apos;rsatish
      </Button>
      <span className="text-xs text-subtle">Ko&apos;rish audit jurnaliga yoziladi.</span>
      {data && "error" in data ? <span className="text-xs text-danger-fg">{data.error}</span> : null}
    </div>
  );
}

/** D-125: admin — qabul qilingan tashrif GPS nuqtasini talabaning yashash manzili sifatida qabul qilish. */
export function AdoptVisitGeo({ visitId, label, action }: { visitId: string; label: string; action: (p: LivingFormState, f: FormData) => Promise<LivingFormState> }) {
  const [state, run, pending] = useActionState(action, null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);
  return (
    <form action={run} className="flex flex-col gap-2" data-testid="living-adopt">
      <input type="hidden" name="visitId" value={visitId} />
      <p className="m-0 text-sm text-fg">{label}</p>
      <div>
        <Button type="submit" size="sm" variant="secondary" iconLeft="mapPin" loading={pending}>
          Tashrif nuqtasini manzil sifatida qabul qilish
        </Button>
      </div>
      {state ? <Alert tone={state.ok ? "success" : "danger"}>{[state.message, ...Object.values(state.fields ?? {})].filter(Boolean).join(" — ")}</Alert> : null}
    </form>
  );
}
