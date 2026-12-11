"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Textarea, cn, formatDateTime, formatNumber } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";
import type { SubmissionDto } from "@/server/kpi/submissions";

/*
 * K1 · Tyutor e'tirozi (nizom §14): baholangan mezon bo'yicha asos (≥ 20 belgi) + havolalar, tasdiq checkbox'i.
 * Komissiya javobi — qanoatlantirildi (yangi ball, override) yoki rad (izoh). Bir mezonga bitta e'tiroz.
 */
type Act = (prev: ActionState, form: FormData) => Promise<ActionState>;

export function DisputeForm({
  periodId,
  criterion,
  currentScore,
  dispute,
  canFile,
  readOnlyReason,
  action,
}: {
  periodId: string;
  criterion: { id: string; code: string; name: string; maxScore: number };
  currentScore: number | null;
  dispute: SubmissionDto | null;
  canFile: boolean;
  readOnlyReason: string | null;
  action: Act;
}) {
  const router = useRouter();
  const [state, run, pending] = useActionState(action, null);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  if (dispute) {
    const decision = dispute.reviews.find((r) => r.decision === "approve" || r.decision === "reject");
    const filed = (dispute.fields as { scoreAtFiling?: number | null } | null)?.scoreAtFiling;
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge size="sm" tone={dispute.status === "approved" ? "success" : dispute.status === "rejected" ? "danger" : dispute.status === "in_review" ? "violet" : "info"} dot>
            {dispute.status === "approved" ? "Qanoatlantirildi" : dispute.status === "rejected" ? "Rad etildi" : dispute.statusLabel}
          </Badge>
          {dispute.submittedAt ? <span>Bildirilgan: {formatDateTime(dispute.submittedAt)}</span> : null}
          {dispute.dueAt && (dispute.status === "submitted" || dispute.status === "in_review") ? <span>Javob muddati: {formatDateTime(dispute.dueAt)}</span> : null}
        </div>
        <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">E&apos;tiroz paytidagi ball</dt>
          <dd className="m-0 te-num">{filed === null || filed === undefined ? "—" : formatNumber(filed)}</dd>
          {dispute.status === "approved" && dispute.approvedScore !== null ? (
            <>
              <dt className="text-muted">Komissiya belgilagan ball</dt>
              <dd className="m-0 te-num font-semibold">{formatNumber(dispute.approvedScore)}</dd>
            </>
          ) : null}
        </dl>
        <section aria-label="E'tiroz asosi">
          <h3 className="m-0 mb-1 text-sm font-semibold text-fg">Asos</h3>
          <p className="m-0 whitespace-pre-wrap rounded-md border border-line bg-sunken p-3 text-sm">{dispute.note}</p>
        </section>
        {decision ? (
          <Alert tone={decision.decision === "approve" ? "success" : "warning"} title={`Komissiya javobi · ${decision.actorName ?? "Komissiya"} · ${formatDateTime(decision.decidedAt)}`}>
            {decision.comment ?? "—"}
          </Alert>
        ) : (
          <p className="m-0 text-sm text-muted">Komissiya ko&apos;rib chiqmoqda.</p>
        )}
      </div>
    );
  }

  return (
    <form action={run} className="flex flex-col gap-3">
      <input type="hidden" name="periodId" value={periodId} />
      <input type="hidden" name="criterionId" value={criterion.id} />
      <p className="m-0 text-sm text-muted">
        Joriy ball: <b className="te-num text-fg">{currentScore === null ? "ma'lumot yo'q (0)" : formatNumber(currentScore)}</b> / {formatNumber(criterion.maxScore)}. E&apos;tiroz komissiyaga yuboriladi
        (3 ish kuni). Bir mezonga bitta e&apos;tiroz; yuborilgach o&apos;zgartirib bo&apos;lmaydi.
      </p>
      {readOnlyReason ? <Alert tone="neutral">{readOnlyReason}</Alert> : null}
      <label className="flex flex-col gap-1 text-sm text-fg">
        Asos (majburiy, kamida 20 belgi)*
        <Textarea name="note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} disabled={!canFile} invalid={!!state?.fields?.note} />
        {state?.fields?.note ? <span className="text-xs text-danger-fg">{state.fields.note}</span> : <span className="text-xs text-muted">{note.trim().length} / 20</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm text-fg">
        Dalil havolalari (har qatorda bitta, ixtiyoriy)
        <Textarea name="urls" rows={2} placeholder="https://…" disabled={!canFile} invalid={!!state?.fields?.urls} />
        {state?.fields?.urls ? <span className="text-xs text-danger-fg">{state.fields.urls}</span> : null}
      </label>
      <label className="flex items-start gap-2 text-sm text-fg">
        <input type="checkbox" name="confirm" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} disabled={!canFile} className="mt-1" />
        Keltirilgan asos to&apos;g&apos;ri ekanini tasdiqlayman (asossiz ma&apos;lumot — 501 §10 jarimasi).
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" iconLeft="upload" disabled={!canFile || !confirm || note.trim().length < 20} loading={pending}>
          E&apos;tiroz yuborish
        </Button>
        {state ? <span role="status" className={cn("text-sm", state.ok ? "text-success-fg" : "text-danger-fg")}>{state.message}</span> : null}
      </div>
    </form>
  );
}
