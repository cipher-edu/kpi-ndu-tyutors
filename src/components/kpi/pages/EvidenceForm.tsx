"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, formatDateTime, formatNumber, Textarea, Input, cn } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";
import type { SubmissionDto } from "@/server/kpi/submissions";
import { entriesEditable, entriesSubmitProblem, entryLockReason, type EvidenceFileLimits } from "@/server/kpi/evidence-rules";
import { EvidenceEntries } from "./EvidenceEntries";

/*
 * K1 · Dalil drawer'i (UX §4.9.2, KP §P5): qoralama (umumiy izoh, havolalar, qiymat/soni), D-129 YOZUVLAR (har tadbir/hujjat —
 * sarlavha, sana, izoh, 1–5 fayl ≤ 2 MB), topshirish (tasdiq checkbox'i majburiy), qaytarib olish, qaytarilgan izoh va baholash tarixi.
 */

type Crit = { id: string; code: string; name: string; description: string | null; kind: string; maxScore: number; config: Record<string, unknown>; blockName: string };
type Act = (prev: ActionState, form: FormData) => Promise<ActionState>;

const DECISION: Record<string, string> = { approve: "Tasdiqladi", reject: "Rad etdi", return: "Qaytardi", precheck_note: "Dekan izohi" };

export function EvidenceForm({
  periodId,
  periodRange,
  criterion,
  submission,
  editable,
  readOnlyReason,
  saveAction,
  transitionAction,
  norm = null,
  maxEntries = 10,
  fileLimits,
}: {
  periodId: string;
  periodRange: { from: string; to: string };
  criterion: Crit;
  submission: SubmissionDto | null;
  editable: boolean;
  readOnlyReason: string | null;
  saveAction: Act;
  transitionAction: Act;
  /** D-123: chorak normasi ("kerak X") — komissiya bahosi mezonida tyutor o'z ko'rsatkichini kiritadi. */
  norm?: { target: string; unit: "count" | "pct" } | null;
  /** D-129: yozuvlar chegarasi (sozlanadigan; quantity_capped — kamida cap/perUnit). */
  maxEntries?: number;
  /** D-131: fayl chegaralari (sozlama). */
  fileLimits?: EvidenceFileLimits;
}) {
  const router = useRouter();
  const [saveState, save, saving] = useActionState(saveAction, null);
  const [trState, transition, moving] = useActionState(transitionAction, null);
  const [confirm, setConfirm] = useState(false);
  const [delAsk, setDelAsk] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const [delMsg, setDelMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const s = submission;
  const status = s?.status ?? null;
  const canEdit = editable && entriesEditable(status);
  const lastReturn = s?.reviews.find((r) => r.decision === "return");
  const files = s?.items.filter((i) => i.kind === "file") ?? [];
  const entries = s?.entries ?? [];
  const looseFiles = files.filter((f) => !f.entryId);
  const urls = s?.items.filter((i) => i.kind === "url").map((i) => i.url ?? "") ?? [];
  const infected = files.some((f) => f.scan === "infected");
  const submitProblem = entriesSubmitProblem(entries.map((e) => ({ title: e.title, fileCount: e.files.length })));
  const [qty, setQty] = useState(s?.quantity !== null && s?.quantity !== undefined ? String(s.quantity) : "");
  const cfg = criterion.config as { perUnit?: number; cap?: number; unit?: { uz?: string }; step?: number; levels?: { score: number; label: { uz: string } }[] };

  useEffect(() => {
    if (saveState?.ok || trState?.ok) router.refresh();
  }, [saveState, trState, router]);

  /** D-129: yozuv qo'shishda dalil hali yo'q bo'lsa — qoralama yaratiladi (`POST /api/v1/kpi/submissions`). */
  async function ensureSubmission(): Promise<string | null> {
    const res = await fetch("/api/v1/kpi/submissions", {
      method: "POST",
      headers: { "content-type": "application/json", "x-requested-with": "fetch" },
      body: JSON.stringify({ periodId, criterionId: criterion.id }),
    }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json().catch(() => null)) as { data?: { id?: string } } | null;
    return body?.data?.id ?? null;
  }

  /** D-128: dalilni savatga (faqat qoralama/qaytarilgan; tasdiqlangan/rad etilgan — server 409). */
  async function removeSubmission() {
    if (!s) return;
    setDelBusy(true);
    try {
      const res = await fetch(`/api/v1/kpi/submissions/${s.id}?version=${s.version}`, { method: "DELETE", headers: { "x-requested-with": "fetch" } });
      if (res.ok) {
        setDelMsg({ ok: true, text: "Dalil savatga o'tkazildi (Savat sahifasidan tiklash mumkin)" });
        router.refresh();
      } else {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setDelMsg({ ok: false, text: body?.error?.message ?? "Dalilni o'chirib bo'lmadi" });
      }
    } catch {
      setDelMsg({ ok: false, text: "Internet aloqasi yo'q." });
    } finally {
      setDelBusy(false);
      setDelAsk(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <p className="m-0 text-xs text-muted">{criterion.blockName}</p>
        <p className="m-0 text-sm text-fg">{criterion.description ?? "Mezon bo'yicha dalil (bayonnoma, foto, hisobot va h.k.) yuklang."}</p>
        <p className="m-0 text-xs text-muted">
          Maksimal ball: <span className="te-num font-medium text-fg">{formatNumber(criterion.maxScore)}</span>
          {criterion.kind === "quantity_capped" && cfg.perUnit ? ` · har biri ${formatNumber(cfg.perUnit)} ball, ko'pi bilan ${formatNumber(cfg.cap ?? criterion.maxScore)}` : null}
          {criterion.kind === "manual_scale" ? " · ballni komissiya qo'yadi" : null}
        </p>
      </div>

      {s ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge size="sm" tone={status === "returned" ? "warning" : status === "approved" ? "success" : status === "rejected" ? "danger" : status === "draft" ? "neutral" : "info"}>
            {s.statusLabel}
          </Badge>
          {s.attempt > 1 ? <span>{s.attempt}-urinish</span> : null}
          {s.submittedAt ? <span>Yuborilgan: {formatDateTime(s.submittedAt)}</span> : null}
          {s.dueAt && (status === "submitted" || status === "in_review") ? <span>Baholash muddati: {formatDateTime(s.dueAt)}</span> : null}
          {s.approvedScore !== null ? <span>Ball: <b className="te-num text-fg">{formatNumber(s.approvedScore)}</b></span> : null}
          {s.approvedQuantity !== null ? <span>Tasdiqlangan soni: <b className="te-num text-fg">{s.approvedQuantity}</b></span> : null}
        </div>
      ) : null}

      {status === "returned" && lastReturn ? (
        <Alert tone="warning" title={`Qaytarildi — ${lastReturn.actorName ?? "baholovchi"}, ${formatDateTime(lastReturn.decidedAt)}`}>
          {lastReturn.comment}
        </Alert>
      ) : null}
      {status === "rejected" ? (
        <Alert tone="danger" title="Dalil rad etildi">
          {s?.reviews.find((r) => r.decision === "reject")?.comment ?? ""} Rad etilgan dalil qayta topshirilmaydi; e&apos;tiroz — komissiya raisiga.
        </Alert>
      ) : null}
      {readOnlyReason ? <Alert tone="neutral">{readOnlyReason}</Alert> : null}

      <form action={save} className="flex flex-col gap-3" aria-label="Dalil ma'lumotlari">
        <input type="hidden" name="periodId" value={periodId} />
        <input type="hidden" name="criterionId" value={criterion.id} />
        <input type="hidden" name="version" value={s?.version ?? ""} />
        <label className="flex flex-col gap-1 text-sm text-fg">
          Umumiy izoh (ixtiyoriy; har tadbir — alohida yozuvda)
          <Textarea name="note" rows={4} defaultValue={s?.note ?? ""} disabled={!canEdit} maxLength={4000} invalid={!!saveState?.fields?.note} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-fg">
            Havola sanasi <span className="text-xs text-muted">(ixtiyoriy)</span>
            <Input type="date" name="eventDate" min={periodRange.from} max={periodRange.to} defaultValue={s?.items.find((i) => i.kind === "url" && i.eventDate)?.eventDate ?? ""} disabled={!canEdit} invalid={!!saveState?.fields?.eventDate} />
            {saveState?.fields?.eventDate ? <span className="text-xs text-danger-fg">{saveState.fields.eventDate}</span> : null}
          </label>
          {criterion.kind === "quantity_capped" ? (
            <label className="flex flex-col gap-1 text-sm text-fg">
              Soni ({cfg.unit?.uz ?? "dona"})
              <Input type="number" name="quantity" min={0} max={1000} step={1} value={qty} onChange={(e) => setQty(e.target.value)} disabled={!canEdit} />
              {entries.length ? (
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted" data-testid="qty-hint">
                  Yozuvlar: {entries.length} ta
                  {canEdit && qty !== String(entries.length) ? (
                    <button type="button" className="text-link hover:underline" onClick={() => setQty(String(entries.length))}>
                      Miqdorni {entries.length} ga tenglash
                    </button>
                  ) : null}
                  <span>(bo&apos;sh qolsa — yozuvlar soni)</span>
                </span>
              ) : null}
            </label>
          ) : null}
          {criterion.kind === "manual_scale" && norm ? (
            <label className="flex flex-col gap-1 text-sm text-fg">
              Bajarildi (kerak {norm.target}){norm.unit === "pct" ? ", %" : ""}
              <Input type="number" name="claimedValue" min={0} max={norm.unit === "pct" ? 100 : undefined} step="any" defaultValue={s?.claimedValue ?? ""} disabled={!canEdit} />
              <span className="text-xs text-muted">Komissiya baholash oynasida norma bilan birga ko&apos;rsatiladi.</span>
            </label>
          ) : null}
          {criterion.kind === "range" ? (
            <label className="flex flex-col gap-1 text-sm text-fg">
              Qiymat
              <Input type="number" name="claimedValue" min={0} step="0.01" defaultValue={s?.claimedValue ?? ""} disabled={!canEdit} />
            </label>
          ) : null}
        </div>
        <label className="flex flex-col gap-1 text-sm text-fg">
          Havolalar (ixtiyoriy; har qatorda bittasi, faqat http/https)
          <Textarea name="urls" rows={2} defaultValue={urls.join("\n")} disabled={!canEdit} invalid={!!saveState?.fields?.urls} placeholder="https://…" />
          {saveState?.fields?.urls ? <span className="text-xs text-danger-fg">{saveState.fields.urls}</span> : null}
        </label>
        {saveState ? (
          <p role="status" className={cn("m-0 text-sm", saveState.ok ? "text-success-fg" : "text-danger-fg")}>
            {saveState.message}
          </p>
        ) : null}
        {canEdit ? (
          <div>
            <Button type="submit" variant="secondary" loading={saving} iconLeft="check">
              {s ? "Qoralamani saqlash" : "Qoralama yaratish"}
            </Button>
          </div>
        ) : null}
      </form>

      <EvidenceEntries
        submissionId={s?.id ?? null}
        ensureSubmission={ensureSubmission}
        entries={entries}
        looseFiles={looseFiles}
        canEdit={canEdit}
        lockNote={!canEdit && s ? (status === "approved" || status === "rejected" ? `${entryLockReason(status)} — yozuvlar va fayllar saqlanadi.` : entryLockReason(status)) : null}
        maxEntries={maxEntries}
        limits={fileLimits}
        periodRange={periodRange}
        onChanged={() => router.refresh()}
      />

      {s && editable && (status === "draft" || status === "returned") ? (
        <form action={transition} className="flex flex-col gap-3 rounded-card border border-line bg-sunken p-4">
          <input type="hidden" name="id" value={s.id} />
          <input type="hidden" name="version" value={s.version} />
          <input type="hidden" name="action" value={status === "returned" ? "resubmit" : "submit"} />
          <p className="m-0 text-xs text-muted">
            Topshirgandan so&apos;ng baholovchi 3 ish kuni ichida ko&apos;rib chiqadi. Baholovchi olmaguncha qaytarib olishingiz mumkin. Asossiz yoki soxta
            ma&apos;lumot — umumiy baldan −10% (501-ilova 2, §10).
          </p>
          <label className="flex items-center gap-2 text-sm text-fg">
            <input type="checkbox" name="confirm" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            Ma&apos;lumotlar to&apos;g&apos;riligini tasdiqlayman
          </label>
          {infected ? <p className="m-0 text-xs text-danger-fg">Xavfli fayl bor — topshirish bloklangan.</p> : null}
          {submitProblem ? <p className="m-0 text-xs text-warning-fg" data-testid="submit-problem">{submitProblem}</p> : null}
          {trState ? <p role="status" className={cn("m-0 text-sm", trState.ok ? "text-success-fg" : "text-danger-fg")}>{trState.message}</p> : null}
          <div>
            <Button type="submit" variant="primary" iconLeft="upload" disabled={!confirm || infected || !!submitProblem} loading={moving}>
              {status === "returned" ? "Qayta topshirish" : "Topshirish"}
            </Button>
          </div>
        </form>
      ) : null}

      {s && status === "submitted" && !s.reviewerId ? (
        <form action={transition} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="id" value={s.id} />
          <input type="hidden" name="version" value={s.version} />
          <input type="hidden" name="action" value="withdraw" />
          <Button type="submit" variant="secondary" iconLeft="arrowDown" loading={moving}>
            Qaytarib olish
          </Button>
          <span className="text-xs text-muted">Dalil qoralamaga qaytadi va navbatdan chiqariladi.</span>
          {trState && !trState.ok ? <span className="text-sm text-danger-fg">{trState.message}</span> : null}
        </form>
      ) : null}
      {trState?.ok && status !== "draft" && status !== "returned" ? <p role="status" className="m-0 text-sm text-success-fg">{trState.message}</p> : null}

      {s && editable && (status === "draft" || status === "returned") && s.type !== "appeal" ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="evidence-delete">
          {delAsk ? (
            <>
              <Button type="button" size="sm" variant="danger" iconLeft="trash" loading={delBusy} onClick={() => void removeSubmission()}>
                Ha, savatga o&apos;tkazish
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={delBusy} onClick={() => setDelAsk(false)}>
                Bekor
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" variant="danger-ghost" iconLeft="trash" onClick={() => setDelAsk(true)}>
              Dalilni o&apos;chirish
            </Button>
          )}
          <span className="text-xs text-muted">O&apos;chirilgan dalil Savatga tushadi va tiklanishi mumkin.</span>
        </div>
      ) : null}
      {s && (status === "approved" || status === "rejected") ? (
        <p className="m-0 text-xs text-muted" data-testid="evidence-delete-locked">
          Tasdiqlangan/rad etilgan hujjatni o&apos;chirib bo&apos;lmaydi (fayllari ham).
        </p>
      ) : null}
      {delMsg ? (
        <p role="status" className={cn("m-0 text-sm", delMsg.ok ? "text-success-fg" : "text-danger-fg")}>
          {delMsg.text}
        </p>
      ) : null}

      {s?.reviews.length ? (
        <section aria-label="Baholash tarixi" className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold text-fg">Baholash tarixi</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {s.reviews.map((r, i) => (
              <li key={i} className="rounded-md border border-line px-3 py-2 text-sm">
                <span className="font-medium text-fg">{DECISION[r.decision] ?? r.decision}</span>
                <span className="text-muted"> · {r.actorName ?? "—"} · {formatDateTime(r.decidedAt)}</span>
                {r.score !== null ? <span className="te-num"> · {formatNumber(r.score)} ball</span> : null}
                {r.comment ? <p className="m-0 mt-1 text-muted">{r.comment}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
