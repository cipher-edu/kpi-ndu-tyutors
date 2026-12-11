"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Input, Textarea, cn, formatDateTime, formatFileSize, formatNumber } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";
import type { SubmissionDto } from "@/server/kpi/submissions";
import { checkFile, DEFAULT_FILE_LIMITS, EVIDENCE_TYPES_TEXT, FILE_TITLE_MAX, formatMb, MAX_FILES_PER_APPEAL, type EvidenceFileLimits } from "@/server/kpi/evidence-rules";

/*
 * D-123 · Yakuniy natijadan keyingi e'tiroz: tyutor natija e'lon qilingandan N kun ichida mezon bo'yicha sabab (≥ 20 belgi)
 * + ≤ 5 fayl (D-129: ≤ 2 MB, tavsif ixtiyoriy — standart asl nom) bilan e'tiroz beradi; komissiya raisi M kun ichida qanoatlantiradi (yangi ball) yoki rad etadi.
 * Qoralama → fayllar → yuborish. Yuborilgach o'zgartirib bo'lmaydi.
 */
type Act = (prev: ActionState, form: FormData) => Promise<ActionState>;
const MAX_FILES = MAX_FILES_PER_APPEAL;

export function AppealForm({
  periodId,
  criterion,
  currentScore,
  appeal,
  window,
  decideDays,
  saveAction,
  submitAction,
  fileLimits = DEFAULT_FILE_LIMITS,
}: {
  periodId: string;
  criterion: { id: string; code: string; name: string; maxScore: number };
  currentScore: number | null;
  appeal: SubmissionDto | null;
  window: { state: "not_final" | "open" | "expired"; until: string | null; daysLeft: number | null };
  decideDays: number;
  saveAction: Act;
  submitAction: Act;
  /** D-131: fayl hajmi (sozlama; server bilan bir manba). */
  fileLimits?: EvidenceFileLimits;
}) {
  const EVIDENCE_MAX_MB = formatMb(fileLimits.maxMb);
  const router = useRouter();
  const [saveState, save, saving] = useActionState(saveAction, null);
  const [subState, submit, submitting] = useActionState(submitAction, null);
  const [note, setNote] = useState(appeal?.note ?? "");
  const [desc, setDesc] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fileMsg, setFileMsg] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (saveState?.ok || subState?.ok) router.refresh();
  }, [saveState, subState, router]);

  const draft = !appeal || appeal.status === "draft";
  const canEdit = draft && window.state === "open";
  const files = (appeal?.items ?? []).filter((i) => i.kind === "file" && i.fileId);

  async function upload(f: File) {
    if (!appeal) return;
    const chk = checkFile({ name: f.name, size: f.size, type: f.type }, fileLimits.maxBytes);
    if (!chk.ok) {
      if (fileRef.current) fileRef.current.value = "";
      return setFileMsg({ tone: "danger", text: chk.code === "too_large" && chk.compressible ? `Fayl ${EVIDENCE_MAX_MB} MB dan katta — rasmni kichraytirib qayta tanlang` : chk.message });
    }
    setUploading(true);
    setFileMsg(null);
    try {
      const fd = new FormData();
      fd.set("file", f);
      if (desc.trim()) fd.set("title", desc.trim());
      const res = await fetch(`/api/v1/kpi/submissions/${appeal.id}/files`, { method: "POST", body: fd, headers: { "x-requested-with": "fetch" } });
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) setFileMsg({ tone: "danger", text: body?.error?.message ?? "Faylni yuklab bo'lmadi" });
      else {
        setFileMsg({ tone: "success", text: "Fayl yuklandi" });
        setDesc("");
        router.refresh();
      }
    } catch {
      setFileMsg({ tone: "danger", text: "Internet aloqasi yo'q. Fayl yuklanmadi." });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removeFile(fileId: string) {
    if (!appeal) return;
    const res = await fetch(`/api/v1/kpi/submissions/${appeal.id}/files/${fileId}`, { method: "DELETE", headers: { "x-requested-with": "fetch" } });
    if (res.ok) router.refresh();
    else setFileMsg({ tone: "danger", text: "Faylni o'chirib bo'lmadi" });
  }

  const filed = (appeal?.fields as { scoreAtFiling?: number | null } | null)?.scoreAtFiling;
  const decision = appeal?.reviews.find((r) => r.decision === "approve" || r.decision === "reject");

  return (
    <div className="flex flex-col gap-4" data-testid="appeal-form">
      <p className="m-0 text-sm text-muted">
        Yakuniy ball: <b className="te-num text-fg">{currentScore === null ? "—" : formatNumber(currentScore)}</b> / {formatNumber(criterion.maxScore)}. E&apos;tirozni komissiya raisi {decideDays} kun ichida ko&apos;rib chiqadi.
        Qanoatlantirilsa natija avtomatik qayta hisoblanadi va reyting yangilanadi. Bir mezonga bitta e&apos;tiroz.
      </p>

      {appeal && appeal.status !== "draft" ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Badge size="sm" tone={appeal.status === "approved" ? "success" : appeal.status === "rejected" ? "danger" : "info"} dot>
              {appeal.status === "approved" ? "Qanoatlantirildi" : appeal.status === "rejected" ? "Rad etildi" : "Ko'rib chiqilmoqda"}
            </Badge>
            {appeal.submittedAt ? <span>Yuborilgan: {formatDateTime(appeal.submittedAt)}</span> : null}
            {appeal.dueAt && (appeal.status === "submitted" || appeal.status === "in_review") ? <span>Javob muddati: {formatDateTime(appeal.dueAt)}</span> : null}
          </div>
          <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">E&apos;tiroz paytidagi ball</dt>
            <dd className="m-0 te-num">{filed === null || filed === undefined ? "—" : formatNumber(filed)}</dd>
            {appeal.status === "approved" && appeal.approvedScore !== null ? (
              <>
                <dt className="text-muted">Yangi ball</dt>
                <dd className="m-0 te-num font-semibold">{formatNumber(appeal.approvedScore)}</dd>
              </>
            ) : null}
          </dl>
          <section aria-label="E'tiroz sababi">
            <h3 className="m-0 mb-1 text-sm font-semibold text-fg">Sabab</h3>
            <p className="m-0 whitespace-pre-wrap rounded-md border border-line bg-sunken p-3 text-sm">{appeal.note}</p>
          </section>
          {files.length ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {files.map((f) => (
                <li key={f.id}>
                  <a href={`/api/v1/files/${f.fileId}`} className="text-link hover:underline">{f.fileName}</a>
                  {f.text ? <span className="text-xs text-muted"> — {f.text}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {decision ? (
            <Alert tone={decision.decision === "approve" ? "success" : "warning"} title={`Komissiya raisi qarori · ${decision.actorName ?? "Rais"} · ${formatDateTime(decision.decidedAt)}`}>
              {decision.comment ?? "—"}
            </Alert>
          ) : (
            <p className="m-0 text-sm text-muted">Komissiya raisi ko&apos;rib chiqmoqda.</p>
          )}
        </>
      ) : (
        <>
          {window.state === "open" ? (
            <Alert tone="info">E&apos;tiroz berish muddati: {window.until ? formatDateTime(window.until) : "—"} gacha ({window.daysLeft} kun qoldi).</Alert>
          ) : window.state === "expired" ? (
            <Alert tone="neutral">E&apos;tiroz berish muddati tugagan{window.until ? ` (${formatDateTime(window.until)})` : ""}.</Alert>
          ) : (
            <Alert tone="neutral">E&apos;tiroz yakuniy natija e&apos;lon qilingandan (davr yopilgandan) keyin beriladi.</Alert>
          )}
          <form action={save} className="flex flex-col gap-3">
            <input type="hidden" name="periodId" value={periodId} />
            <input type="hidden" name="criterionId" value={criterion.id} />
            <label className="flex flex-col gap-1 text-sm text-fg">
              Sabab (majburiy, kamida 20 belgi)*
              <Textarea name="note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} disabled={!canEdit} invalid={!!saveState?.fields?.note} />
              {saveState?.fields?.note ? <span className="text-xs text-danger-fg">{saveState.fields.note}</span> : <span className="text-xs text-muted">{note.trim().length} / 20</span>}
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="secondary" disabled={!canEdit || note.trim().length < 20} loading={saving}>
                {appeal ? "Sababni saqlash" : "Qoralama yaratish"}
              </Button>
              {saveState ? <span role="status" className={cn("text-sm", saveState.ok ? "text-success-fg" : "text-danger-fg")}>{saveState.message}</span> : null}
            </div>
          </form>

          {appeal ? (
            <section aria-label="Fayllar" className="flex flex-col gap-2 border-t border-line-subtle pt-3">
              <h3 className="m-0 text-sm font-semibold text-fg">Fayllar ({files.length} / {MAX_FILES})</h3>
              {files.length ? (
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                  {files.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center gap-2">
                      <a href={`/api/v1/files/${f.fileId}`} className="min-w-0 truncate text-link hover:underline">{f.fileName}</a>
                      <span className="text-xs text-muted">{f.fileSize ? formatFileSize(f.fileSize) : ""}{f.text ? ` · ${f.text}` : ""}</span>
                      {canEdit ? (
                        <button type="button" className="text-xs text-danger-fg hover:underline" onClick={() => removeFile(f.fileId!)}>
                          O&apos;chirish
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-xs text-muted">Fayl qo&apos;shilmagan (ixtiyoriy).</p>
              )}
              {canEdit && files.length < MAX_FILES ? (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Fayl tavsifi (ixtiyoriy, standart — fayl nomi)
                    <Input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={FILE_TITLE_MAX} placeholder="masalan: tadbir bayonnomasi" />
                  </label>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
                    disabled={uploading}
                    className="text-sm"
                    aria-label="E'tiroz fayli"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void upload(f);
                    }}
                  />
                  <span className="text-2xs text-subtle">{EVIDENCE_TYPES_TEXT} · har biri ≤ {EVIDENCE_MAX_MB} MB · ko&apos;pi bilan {MAX_FILES} ta</span>
                </div>
              ) : null}
              {fileMsg ? <span role="status" className={cn("text-sm", fileMsg.tone === "success" ? "text-success-fg" : "text-danger-fg")}>{fileMsg.text}</span> : null}
            </section>
          ) : null}

          {appeal ? (
            <form action={submit} className="flex flex-col gap-3 border-t border-line-subtle pt-3">
              <input type="hidden" name="id" value={appeal.id} />
              <label className="flex items-start gap-2 text-sm text-fg">
                <input type="checkbox" name="confirm" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} disabled={!canEdit} className="mt-1" />
                Keltirilgan asos to&apos;g&apos;ri ekanini tasdiqlayman. Yuborilgach o&apos;zgartirib bo&apos;lmaydi.
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" variant="primary" iconLeft="upload" disabled={!canEdit || !confirm || (appeal.note ?? "").trim().length < 20} loading={submitting}>
                  E&apos;tirozni yuborish
                </Button>
                {subState ? <span role="status" className={cn("text-sm", subState.ok ? "text-success-fg" : "text-danger-fg")}>{subState.message}</span> : null}
              </div>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
