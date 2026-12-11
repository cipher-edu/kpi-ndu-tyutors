"use client";

import { useActionState, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Input, Select, Textarea, cn } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";

/*
 * K1 · `/kpi/review/flags` formalari: taklif (false_data / student_winner / over_norm) va qaror (tasdiq — komissiya qarori №, bekor — sabab).
 */
type Act = (prev: ActionState, form: FormData) => Promise<ActionState>;
type Opt = { id: string; name: string; facultyName: string | null; studentCount: number | null };

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg">
      {label}
      {children}
      {error ? <span className="text-xs text-danger-fg">{error}</span> : hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

function useDone(state: ActionState, closeHref?: string) {
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) {
      if (closeHref) router.replace(closeHref, { scroll: false });
      router.refresh();
    }
  }, [state, router, closeHref]);
}

export function ProposeFlagForm({
  kind,
  periodId,
  periodRange,
  tutors,
  tutorId,
  students,
  normMax,
  action,
  closeHref,
}: {
  kind: "false_data" | "student_winner" | "over_norm";
  periodId: string;
  periodRange: { from: string; to: string };
  tutors: Opt[];
  tutorId: string | null;
  students: { id: string; name: string; groupName: string | null }[] | null;
  normMax: number | null;
  action: Act;
  closeHref: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [state, run, pending] = useActionState(action, null);
  const [tutor, setTutor] = useState(tutorId ?? "");
  const f = state?.fields ?? {};
  useDone(state, closeHref);

  const tutorOpts = tutors.map((t) => ({ value: t.id, label: `${t.name}${t.facultyName ? ` — ${t.facultyName}` : ""}${kind === "over_norm" && t.studentCount !== null ? ` (${t.studentCount} talaba)` : ""}` }));

  function pickTutor(v: string) {
    setTutor(v);
    if (kind === "student_winner") {
      const q = new URLSearchParams(sp.toString());
      if (v) q.set("tutor", v);
      else q.delete("tutor");
      router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    }
  }

  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="flag" value={kind} />
      <input type="hidden" name="periodId" value={periodId} />
      {kind === "false_data" ? (
        <Alert tone="warning">Oddiy rad etish jarima emas. Bu flag faqat Ishchi komissiyaning alohida qarori bilan tasdiqlanadi (501 §10): yakuniy ball × 0,90, davrda bir marta.</Alert>
      ) : kind === "student_winner" ? (
        <Alert tone="info">Faqat respublika yoki xalqaro darajadagi g&apos;oliblik (1–3-o&apos;rin, g&apos;olib/sovrindor diplomi), hisobot davrida, talaba shu tyutorga biriktirilgan bo&apos;lsa (501 §11). +15 ball davrda bir marta.</Alert>
      ) : (
        <Alert tone="info">Talabalar soni me&apos;yordan qat&apos;iy ko&apos;p ({normMax !== null ? `> ${normMax}` : "me'yor modelda yo'q"}) bo&apos;lsa, komissiya qarori bilan A × 1,10 (501 §12). Tasdiqsiz avtomatik qo&apos;llanmaydi.</Alert>
      )}
      <Field label="Tyutor*" error={f.tutorId}>
        <Select name="tutorId" options={tutorOpts} value={tutor} onChange={pickTutor} placeholder="Tanlang…" invalid={!!f.tutorId} />
      </Field>
      {kind === "student_winner" ? (
        <>
          <Field label="Talaba*" error={f.studentId} hint={!tutor ? "Avval tyutorni tanlang" : students && !students.length ? "Bu tyutorga davrda biriktirilgan talaba topilmadi" : undefined}>
            <Select name="studentId" options={(students ?? []).map((s) => ({ value: s.id, label: `${s.name}${s.groupName ? ` — ${s.groupName}` : ""}` }))} placeholder="Tanlang…" disabled={!students?.length} invalid={!!f.studentId} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Daraja*" error={f.level}>
              <Select name="level" options={[{ value: "republic", label: "Respublika" }, { value: "international", label: "Xalqaro" }]} defaultValue="republic" />
            </Field>
            <Field label="O'rin*" error={f.place} hint="1, 2, 3 yoki “g'olib” / “sovrindor”">
              <Input name="place" maxLength={60} invalid={!!f.place} />
            </Field>
          </div>
          <Field label="Tanlov / olimpiada nomi*" error={f.event}>
            <Input name="event" maxLength={300} invalid={!!f.event} />
          </Field>
          <Field label="G'oliblik sanasi*" error={f.wonOn} hint={`${periodRange.from} – ${periodRange.to}`}>
            <Input name="wonOn" type="date" min={periodRange.from} max={periodRange.to} invalid={!!f.wonOn} />
          </Field>
        </>
      ) : null}
      <Field label={kind === "student_winner" ? "Diplom / buyruq havolasi*" : kind === "false_data" ? "Dalil havolasi*" : "Hujjat havolasi (ixtiyoriy)"} error={f.evidenceUrl}>
        <Input name="evidenceUrl" type="url" placeholder="https://…" maxLength={1000} invalid={!!f.evidenceUrl} />
      </Field>
      <Field label={kind === "false_data" ? "Asos (majburiy, kamida 20 belgi)*" : "Izoh"} error={f.note}>
        <Textarea name="note" rows={3} maxLength={4000} invalid={!!f.note} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" iconLeft="plus" loading={pending}>
          Taklif qilish
        </Button>
        {state ? <span role="status" className={cn("text-sm", state.ok ? "text-success-fg" : "text-danger-fg")}>{state.message}</span> : null}
      </div>
    </form>
  );
}

export function FlagDecisionForm({ id, version, canConfirm, canRevoke, action, closeHref }: { id: string; version: number; canConfirm: boolean; canRevoke: boolean; action: Act; closeHref: string }) {
  const [state, run, pending] = useActionState(action, null);
  const [ref, setRef] = useState("");
  const [reason, setReason] = useState("");
  const f = state?.fields ?? {};
  useDone(state, closeHref);
  return (
    <div className="flex flex-col gap-4">
      {canConfirm ? (
        <form action={run} className="flex flex-col gap-2 rounded-card border border-line p-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="action" value="confirm" />
          <Field label="Ishchi komissiya qarori (№ va sana)*" error={f.decisionRef} hint="Masalan: 3-son bayonnoma, 25.12.2026">
            <Input name="decisionRef" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={200} invalid={!!f.decisionRef} />
          </Field>
          <div>
            <Button type="submit" variant="primary" iconLeft="check" disabled={ref.trim().length < 3} loading={pending}>
              Tasdiqlash
            </Button>
          </div>
        </form>
      ) : null}
      {canRevoke ? (
        <form action={run} className="flex flex-col gap-2 rounded-card border border-line p-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="action" value="revoke" />
          <Field label="Bekor qilish sababi (kamida 10 belgi)*" error={f.reason}>
            <Textarea name="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} invalid={!!f.reason} />
          </Field>
          <div>
            <Button type="submit" variant="danger-ghost" iconLeft="xCircle" disabled={reason.trim().length < 10} loading={pending}>
              Bekor qilish
            </Button>
          </div>
        </form>
      ) : null}
      {state ? <p role="status" className={cn("m-0 text-sm", state.ok ? "text-success-fg" : "text-danger-fg")}>{state.message}</p> : null}
    </div>
  );
}
