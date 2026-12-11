"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, formatDateTime, formatFileSize, formatNumber, Textarea, Input, cn } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";
import type { SubmissionDto } from "@/server/kpi/submissions";

/*
 * K1 · Dalil drawer'i (UX §4.9.2, KP §P5): qoralama (izoh, sana, havolalar, qiymat/soni), fayllar (≤ 10, ≤ 10 MB, PDF/JPG/PNG/WebP/DOCX/XLSX),
 * topshirish (tasdiq checkbox'i majburiy), qaytarib olish, qaytarilgan izoh va baholash tarixi.
 */

type Crit = { id: string; code: string; name: string; description: string | null; kind: string; maxScore: number; config: Record<string, unknown>; blockName: string };
type Act = (prev: ActionState, form: FormData) => Promise<ActionState>;

const DECISION: Record<string, string> = { approve: "Tasdiqladi", reject: "Rad etdi", return: "Qaytardi", precheck_note: "Dekan izohi" };
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 4;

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
}) {
  const router = useRouter();
  const [saveState, save, saving] = useActionState(saveAction, null);
  const [trState, transition, moving] = useActionState(transitionAction, null);
  const [uploading, setUploading] = useState(false);
  const [fileMsg, setFileMsg] = useState<{ tone: "danger" | "warning" | "success"; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const s = submission;
  const status = s?.status ?? null;
  const canEdit = editable && (!s || status === "draft" || status === "returned");
  const lastReturn = s?.reviews.find((r) => r.decision === "return");
  const files = s?.items.filter((i) => i.kind === "file") ?? [];
  const urls = s?.items.filter((i) => i.kind === "url").map((i) => i.url ?? "") ?? [];
  const infected = files.some((f) => f.scan === "infected");
  const cfg = criterion.config as { perUnit?: number; cap?: number; unit?: { uz?: string }; step?: number; levels?: { score: number; label: { uz: string } }[] };

  useEffect(() => {
    if (saveState?.ok || trState?.ok) router.refresh();
  }, [saveState, trState, router]);

  async function upload(f: File) {
    if (!s) return;
    if (f.size > MAX_BYTES) return setFileMsg({ tone: "danger", text: "Fayl 5 MB dan katta" });
    if (note.trim().length < 3) return setFileMsg({ tone: "danger", text: "Avval fayl tavsifini yozing (kamida 3 belgi)" });
    setUploading(true);
    setFileMsg(null);
    try {
      const fd = new FormData();
      fd.set("file", f);
      fd.set("description", note.trim());
      const res = await fetch(`/api/v1/kpi/submissions/${s.id}/files`, { method: "POST", body: fd, headers: { "x-requested-with": "fetch" } });
      const body = (await res.json().catch(() => null)) as { data?: { duplicate?: boolean }; error?: { message?: string } } | null;
      if (!res.ok) setFileMsg({ tone: "danger", text: body?.error?.message ?? "Faylni yuklab bo'lmadi" });
      else {
        setFileMsg(body?.data?.duplicate ? { tone: "warning", text: "Yuklandi. Diqqat: xuddi shu fayl tizimda boshqa dalilda ham bor." } : { tone: "success", text: "Fayl yuklandi" });
        setNote("");
        setPicked(null);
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
    if (!s) return;
    const res = await fetch(`/api/v1/kpi/submissions/${s.id}/files/${fileId}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else setFileMsg({ tone: "danger", text: "Faylni o'chirib bo'lmadi" });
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
          Izoh (nima qilindi, qachon, kim ishtirok etdi)
          <Textarea name="note" rows={4} defaultValue={s?.note ?? ""} disabled={!canEdit} maxLength={4000} invalid={!!saveState?.fields?.note} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-fg">
            Tadbir sanasi
            <Input type="date" name="eventDate" min={periodRange.from} max={periodRange.to} defaultValue={s?.items.find((i) => i.eventDate)?.eventDate ?? ""} disabled={!canEdit} invalid={!!saveState?.fields?.eventDate} />
            {saveState?.fields?.eventDate ? <span className="text-xs text-danger-fg">{saveState.fields.eventDate}</span> : null}
          </label>
          {criterion.kind === "quantity_capped" ? (
            <label className="flex flex-col gap-1 text-sm text-fg">
              Soni ({cfg.unit?.uz ?? "dona"})
              <Input type="number" name="quantity" min={0} max={1000} step={1} defaultValue={s?.quantity ?? ""} disabled={!canEdit} />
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
          Havolalar (har qatorda bittasi, faqat http/https)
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

      <section aria-label="Fayllar" className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold text-fg">Fayllar ({files.length}/{MAX_FILES})</h3>
        {files.length ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {files.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm">
                <span className="flex min-w-0 flex-col">
                  <a href={`/api/v1/files/${f.fileId}`} className="min-w-0 truncate text-link hover:underline">
                    {f.fileName}
                  </a>
                  {f.text ? <span className="text-xs text-muted">{f.text}</span> : null}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  {f.fileSize ? formatFileSize(f.fileSize) : null}
                  {f.scan === "infected" ? <Badge tone="danger" size="sm">Xavfli</Badge> : null}
                  {canEdit && f.fileId ? (
                    <Button type="button" size="xs" variant="danger-ghost" iconLeft="trash" onClick={() => removeFile(f.fileId!)}>
                      O&apos;chirish
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted">Fayl yo&apos;q.</p>
        )}
        {canEdit ? (
          s ? (
            <div className="flex flex-col gap-2 rounded-md border border-dashed border-line p-3">
              <label className="flex flex-col gap-1 text-sm text-fg">
                Fayl tavsifi <span className="text-xs text-muted">(majburiy: nima ekanligi, sana, tadbir nomi)</span>
                <input
                  type="text"
                  value={note}
                  maxLength={300}
                  disabled={uploading || files.length >= MAX_FILES}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Masalan: 12.12.2026 ota-onalar yig'ilishi bayonnomasi"
                  className="rounded-md border border-line bg-surface px-3 py-2 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg">
                Fayl (PDF, JPG, PNG, WebP, DOCX, XLSX; har biri ≤ 5 MB; {MAX_FILES} tagacha)
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,application/pdf,image/*"
                  disabled={uploading || files.length >= MAX_FILES}
                  onChange={(e) => setPicked(e.target.files?.[0] ?? null)}
                  className="text-sm"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="secondary" iconLeft="upload" loading={uploading} disabled={!picked || note.trim().length < 3 || files.length >= MAX_FILES} onClick={() => picked && void upload(picked)}>
                  Yuklash
                </Button>
                <span className="text-xs text-muted">
                  {files.length >= MAX_FILES ? `Limit: ${MAX_FILES} ta fayl yuklangan.` : "Rasm metama'lumotlari (joylashuv) saqlanmaydi."}
                </span>
              </div>
            </div>
          ) : (
            <p className="m-0 text-xs text-muted">Fayl yuklash uchun avval qoralamani yarating.</p>
          )
        ) : null}
        {uploading ? <p className="m-0 text-xs text-muted" role="status">Yuklanmoqda…</p> : null}
        {fileMsg ? <p role="status" className={cn("m-0 text-xs", fileMsg.tone === "danger" ? "text-danger-fg" : fileMsg.tone === "warning" ? "text-warning-fg" : "text-success-fg")}>{fileMsg.text}</p> : null}
      </section>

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
          {trState ? <p role="status" className={cn("m-0 text-sm", trState.ok ? "text-success-fg" : "text-danger-fg")}>{trState.message}</p> : null}
          <div>
            <Button type="submit" variant="primary" iconLeft="upload" disabled={!confirm || infected} loading={moving}>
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
