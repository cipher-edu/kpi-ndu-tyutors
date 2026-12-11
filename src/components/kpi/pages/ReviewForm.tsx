"use client";

import { useActionState, useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Input, Modal, Textarea, cn, formatDate, formatDateTime, formatFileSize, formatNumber } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";
import type { SubmissionDto } from "@/server/kpi/submissions";

/*
 * K1 · Baholash paneli (KP §P6): olish → tasdiqlash (ball/miqdor) / qaytarish (izoh*) / rad (modal, izoh*) / qo'yib yuborish.
 * Dekan (`kpi.dean_precheck`) — faqat izoh va qaytarish. Avtomatik tasdiqlash yo'q.
 * D-129: dalil yozuvlar bo'yicha guruhlangan (sarlavha, sana, izoh, fayllar); quantity_capped — har yozuv "hisoblanadi/hisoblanmaydi",
 * tasdiqlangan miqdor = belgilangan yozuvlar soni (server ham tekshiradi).
 */
type Act = (prev: ActionState, form: FormData) => Promise<ActionState>;
type Crit = { code: string; name: string; kind: string; maxScore: number; config: Record<string, unknown>; description: string | null };

const DECISION: Record<string, string> = { approve: "Tasdiqladi", reject: "Rad etdi", return: "Qaytardi", precheck_note: "Dekan izohi" };

export function ReviewForm({
  submission: s,
  criterion,
  access,
  mine,
  closed,
  action,
  norm = null,
}: {
  submission: SubmissionDto;
  criterion: Crit;
  access: "full" | "precheck";
  mine: boolean;
  closed: boolean;
  action: Act;
  /** D-123: chorak bajarish normasi ("kerak N · tyutor ko'rsatkichi M") va tavsiya ball. */
  norm?: { target: string; actual: number | null; unit: "count" | "pct"; rule: string; note: string | null; suggest: number | null; actualSource?: "tutor" | "system" } | null;
}) {
  const router = useRouter();
  const [state, run, pending] = useActionState(action, null);
  const [comment, setComment] = useState("");
  const [score, setScore] = useState(s.approvedScore !== null ? String(s.approvedScore) : "");
  const [qty, setQty] = useState(s.quantity !== null ? String(s.quantity) : "");
  const [rejectOpen, setRejectOpen] = useState(false);
  const entries = s.entries ?? [];
  const [counted, setCounted] = useState<Set<string>>(() => new Set(entries.filter((e) => e.counted !== false).map((e) => e.id)));
  const cfg = criterion.config as { step?: number; perUnit?: number; cap?: number; levels?: { score: number; label: { uz: string } }[] };
  const isDispute = s.type === "dispute";
  const step = isDispute ? 0.01 : (cfg.step ?? 0.5);
  const needScore = isDispute || criterion.kind === "manual_scale" || criterion.kind === "range";
  const needQty = !isDispute && criterion.kind === "quantity_capped";
  /** D-129: yozuvlar bo'yicha belgilash rejimi (quantity_capped + yozuvlar bor). */
  const byEntries = needQty && entries.length > 0;
  const qtyValue = byEntries ? String(counted.size) : qty;
  const filedScore = isDispute ? (s.fields as { scoreAtFiling?: number | null } | null)?.scoreAtFiling : undefined;
  const status = s.status;
  const active = status === "submitted" || status === "in_review";
  const canDecide = access === "full" && status === "in_review" && mine && !closed;
  const scoreOk = !needScore || (score !== "" && Number(score.replace(",", ".")) >= 0 && Number(score.replace(",", ".")) <= criterion.maxScore);
  const qtyOk = !needQty || (qtyValue !== "" && Number(qtyValue) >= 0);

  useEffect(() => {
    if (state?.ok) {
      setRejectOpen(false);
      router.refresh();
    }
  }, [state, router]);

  const hidden = (a?: string) => (
    <>
      <input type="hidden" name="id" value={s.id} />
      <input type="hidden" name="version" value={s.version} />
      {a ? <input type="hidden" name="action" value={a} /> : <input type="hidden" name="action" defaultValue="" />}
    </>
  );
  /**
   * Bir formada bir nechta amal tugmasi: submitter `name/value` React form action'ida ishonchli kelmadi (approve → `action` yo'q,
   * "Ruxsat etilmagan qiymat"). Shu sabab bosilgan tugma amali yashirin `action` maydoniga sinxron yoziladi.
   */
  const pick = (a: string) => (e: MouseEvent<HTMLButtonElement>) => {
    // `elements.namedItem("action")` — RadioNodeList (tugmalar ham `action` nomli), shu sabab aniq selektor.
    const el = e.currentTarget.form?.querySelector<HTMLInputElement>('input[type="hidden"][name="action"]');
    if (el) el.value = a;
  };

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Dalil" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge size="sm" tone={status === "approved" ? "success" : status === "rejected" ? "danger" : status === "returned" ? "warning" : status === "in_review" ? "violet" : "info"}>
            {s.statusLabel}
          </Badge>
          {s.attempt > 1 ? <span>{s.attempt}-urinish</span> : null}
          {s.submittedAt ? <span>Yuborilgan: {formatDateTime(s.submittedAt)}</span> : null}
          {s.dueAt && active ? <span>Muddat: {formatDateTime(s.dueAt)}</span> : null}
          {s.reviewerName ? <span>Baholovchi: {s.reviewerName}</span> : null}
        </div>
        <p className="m-0 text-xs text-muted">{criterion.description}</p>
        <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Max ball</dt>
          <dd className="m-0 te-num">{formatNumber(criterion.maxScore)}</dd>
          {s.quantity !== null ? (
            <>
              <dt className="text-muted">Taklif (soni)</dt>
              <dd className="m-0 te-num">{s.quantity}</dd>
            </>
          ) : null}
          {isDispute ? (
            <>
              <dt className="text-muted">E&apos;tiroz paytidagi ball</dt>
              <dd className="m-0 te-num">{filedScore === null || filedScore === undefined ? "ma'lumot yo'q" : formatNumber(filedScore)}</dd>
            </>
          ) : null}
          {s.claimedValue !== null ? (
            <>
              <dt className="text-muted">Taklif (qiymat)</dt>
              <dd className="m-0 te-num">{formatNumber(s.claimedValue)}</dd>
            </>
          ) : null}
        </dl>
        {s.note ? <p className="m-0 whitespace-pre-wrap rounded-md border border-line bg-sunken p-3 text-sm text-fg">{s.note}</p> : <p className="m-0 text-sm text-muted">Izoh yo&apos;q.</p>}
        {entries.length ? (
          <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Yozuvlar" data-testid="review-entries">
            {entries.map((e, idx) => (
              <li key={e.id} className="flex flex-col gap-1.5 rounded-md border border-line p-3" data-testid="review-entry">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="m-0 min-w-0 flex-1 break-words text-sm font-semibold text-fg">
                    <span className="te-num text-muted">{idx + 1}.</span> {e.title}
                    {e.eventDate ? <span className="ml-2 text-xs font-normal text-muted">{formatDate(e.eventDate)}</span> : null}
                  </p>
                  {byEntries ? (
                    canDecide ? (
                      <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg">
                        <input
                          type="checkbox"
                          checked={counted.has(e.id)}
                          onChange={(ev) =>
                            setCounted((prev) => {
                              const n = new Set(prev);
                              if (ev.target.checked) n.add(e.id);
                              else n.delete(e.id);
                              return n;
                            })
                          }
                          aria-label={`Hisoblanadi: ${e.title}`}
                        />
                        Hisoblanadi
                      </label>
                    ) : e.counted !== null ? (
                      <Badge size="sm" tone={e.counted ? "success" : "neutral"}>{e.counted ? "Hisoblandi" : "Hisoblanmadi"}</Badge>
                    ) : null
                  ) : null}
                </div>
                {e.note ? <p className="m-0 whitespace-pre-wrap text-sm text-fg">{e.note}</p> : null}
                {e.files.length ? (
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {e.files.map((f) => (
                      <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
                        <a href={`/api/v1/files/${f.fileId}`} className="min-w-0 truncate text-link hover:underline">
                          📎 {f.text && f.text !== e.title ? f.text : f.fileName}
                        </a>
                        <span className="shrink-0 text-xs text-muted">
                          {f.text && f.text !== e.title && f.text !== f.fileName ? `${f.fileName} · ` : ""}
                          {f.fileSize ? formatFileSize(f.fileSize) : ""}
                          {f.scan === "infected" ? " · xavfli" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-0 text-xs text-warning-fg">Fayl yo&apos;q</p>
                )}
              </li>
            ))}
          </ol>
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {s.items.filter((i) => !i.entryId).map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm">
              {i.kind === "file" ? (
                <span className="flex min-w-0 flex-col">
                  <a href={`/api/v1/files/${i.fileId}`} className="min-w-0 truncate text-link hover:underline">
                    📎 {i.fileName}
                  </a>
                  {i.text ? <span className="text-xs text-muted">{i.text}</span> : null}
                </span>
              ) : i.kind === "url" && i.url ? (
                <a href={i.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 truncate text-link hover:underline">
                  🔗 {(() => {
                    try {
                      return new URL(i.url).host;
                    } catch {
                      return i.url;
                    }
                  })()}
                  <span className="text-muted"> — {i.url}</span>
                </a>
              ) : (
                <span>{i.text ?? i.number}</span>
              )}
              {i.eventDate ? <span className="shrink-0 text-xs text-muted">{i.eventDate}</span> : null}
            </li>
          ))}
          {s.items.length === 0 && entries.length === 0 ? <li className="text-sm text-muted">Fayl yoki havola biriktirilmagan.</li> : null}
        </ul>
      </section>

      {closed ? <p className="m-0 text-sm text-muted">Davr yopilgan — faqat o&apos;qish.</p> : null}

      {access === "full" && !closed && status === "submitted" ? (
        <form action={run} className="flex flex-wrap items-center gap-2">
          {hidden("take")}
          <Button type="submit" variant="primary" iconLeft="userCheck" loading={pending}>
            Olish
          </Button>
          <span className="text-xs text-muted">Olingan dalil boshqa a&apos;zolarga &quot;olingan&quot; bo&apos;lib ko&apos;rinadi.</span>
        </form>
      ) : null}

      {access === "full" && status === "in_review" && !mine ? <p className="m-0 text-sm text-muted">Bu dalilni {s.reviewerName ?? "boshqa a'zo"} ko&apos;rib chiqmoqda.</p> : null}

      {canDecide ? (
        <form action={run} className="flex flex-col gap-3 rounded-card border border-line p-4">
          {hidden()}
          {norm && !isDispute ? (
            <div className="rounded-md border border-info-line bg-info-soft px-3 py-2 text-sm text-fg" data-testid="review-norm">
              Norma: kerak <b className="te-num">{norm.target}</b> · tyutor ko&apos;rsatkichi{" "}
              <b className="te-num">{norm.actual === null ? "ko'rsatilmagan" : `${formatNumber(norm.actual)}${norm.unit === "pct" ? "%" : ""}`}</b>
              {norm.actualSource === "system" ? <span className="text-xs text-muted" data-testid="review-norm-system"> (tizim: ota-ona aloqa jurnali)</span> : null}
              <span className="block text-xs text-muted">{norm.rule}{norm.note ? ` · ${norm.note}` : ""}</span>
              {norm.suggest !== null ? (
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  Tavsiya ball: <b className="te-num">{formatNumber(norm.suggest)}</b>
                  {needScore && canDecide ? (
                    <button type="button" className="text-link hover:underline" onClick={() => setScore(String(norm.suggest))}>
                      Qo&apos;llash
                    </button>
                  ) : null}
                  <span className="text-muted">(yakuniy ballni komissiya qo&apos;yadi)</span>
                </span>
              ) : null}
            </div>
          ) : null}
          {needScore ? (
            <label className="flex flex-col gap-1 text-sm text-fg">
              {isDispute ? "Yangi ball (override)" : "Ball"} (0 – {formatNumber(criterion.maxScore)}, qadam {step})*
              <Input name="score" type="number" min={0} max={criterion.maxScore} step={step} value={score} onChange={(e) => setScore(e.target.value)} invalid={!!state?.fields?.score} data-autofocus />
              {cfg.levels?.length ? <span className="text-xs text-muted">{cfg.levels.map((l) => `${l.score} — ${l.label.uz}`).join(" · ")}</span> : null}
              {state?.fields?.score ? <span className="text-xs text-danger-fg">{state.fields.score}</span> : null}
            </label>
          ) : null}
          {needQty ? (
            <label className="flex flex-col gap-1 text-sm text-fg">
              Tasdiqlangan soni*{cfg.perUnit ? ` (har biri ${cfg.perUnit} ball, ko'pi bilan ${cfg.cap ?? criterion.maxScore})` : ""}
              <Input name="approvedQuantity" type="number" min={0} step={1} value={qtyValue} onChange={(e) => setQty(e.target.value)} readOnly={byEntries} invalid={!!state?.fields?.approvedQuantity} data-testid="approved-qty" />
              {byEntries ? (
                <span className="text-xs text-muted">
                  Yozuvlar bo&apos;yicha: {counted.size} / {entries.length} hisoblanadi{s.quantity !== null ? ` · tyutor taklifi ${s.quantity}` : ""}
                </span>
              ) : null}
              {state?.fields?.approvedQuantity ? <span className="text-xs text-danger-fg">{state.fields.approvedQuantity}</span> : null}
            </label>
          ) : null}
          {byEntries ? (
            <>
              <input type="hidden" name="countedMode" value="1" />
              {[...counted].map((id) => (
                <input key={id} type="hidden" name="countedEntryIds" value={id} />
              ))}
            </>
          ) : null}
          <label className="flex flex-col gap-1 text-sm text-fg">
            {isDispute ? "Komissiya xulosasi (majburiy)*" : "Izoh (tasdiqlashda ixtiyoriy)"}
            <Textarea name="comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" iconLeft="check" name="action" value="approve" onClick={pick("approve")} disabled={!scoreOk || !qtyOk || (isDispute && !comment.trim())} loading={pending}>
              {isDispute ? "Qanoatlantirish" : "Tasdiqlash"}
              {needScore && score ? ` · ${score}` : ""}
            </Button>
            {isDispute ? null : (
              <Button type="submit" variant="secondary" iconLeft="arrowDown" name="action" value="return" onClick={pick("return")} disabled={!comment.trim()}>
                Qaytarish
              </Button>
            )}
            <Button type="button" variant="danger-ghost" iconLeft="xCircle" onClick={() => setRejectOpen(true)}>
              Rad etish
            </Button>
            <Button type="submit" variant="ghost" name="action" value="release" onClick={pick("release")}>
              Qo&apos;yib yuborish
            </Button>
          </div>
          <p className="m-0 text-xs text-muted">
            {isDispute
              ? "E'tiroz (nizom §14): qanoatlantirilsa mezon bali komissiya qo'ygan yangi ball bilan almashtiriladi; rad etilsa — sabab izohda. Har ikkisi auditda."
              : "Qaytarish uchun izoh majburiy: tyutor nimani tuzatishi kerak."}
          </p>
        </form>
      ) : null}

      {access === "precheck" && active && !closed ? (
        <form action={run} className="flex flex-col gap-3 rounded-card border border-line p-4">
          {hidden()}
          <p className="m-0 text-xs text-muted">Dekan oldindan tekshiruvi: faqat izoh yoki qaytarish (ball qo&apos;yilmaydi).</p>
          <Textarea name="comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Xulosa (majburiy)" maxLength={4000} />
          <div className="flex gap-2">
            <Button type="submit" variant="secondary" name="action" value="precheck_note" onClick={pick("precheck_note")} disabled={!comment.trim()} loading={pending}>
              Izoh qoldirish
            </Button>
            <Button type="submit" variant="secondary" name="action" value="return" onClick={pick("return")} disabled={!comment.trim()}>
              Qaytarish
            </Button>
          </div>
        </form>
      ) : null}

      {state ? (
        <p role="status" className={cn("m-0 text-sm", state.ok ? "text-success-fg" : "text-danger-fg")}>
          {state.message}
          {!state.ok && state.fields
            ? Object.entries(state.fields)
                .filter(([k]) => k !== "score" && k !== "approvedQuantity")
                .map(([, v]) => ` · ${v}`)
                .join("")
            : null}
        </p>
      ) : null}

      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title={isDispute ? "E'tirozni rad etish" : "Dalilni rad etish"}
        description={isDispute ? "Mezon bali o'zgarmaydi. Sababni yozing — tyutor uni ko'radi." : "Rad etilgan dalil qayta topshirilmaydi va mezon 0 ball oladi. Tyutor baholangan mezon bo'yicha e'tiroz bildira oladi."}
      >
        <form action={run} className="flex flex-col gap-3">
          {hidden("reject")}
          <Textarea name="comment" rows={3} required placeholder="Rad etish sababi (majburiy)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectOpen(false)}>
              Bekor qilish
            </Button>
            <Button type="submit" variant="danger" disabled={!comment.trim()} loading={pending}>
              Rad etish
            </Button>
          </div>
        </form>
      </Modal>

      {s.reviews.length ? (
        <section aria-label="Baholash tarixi" className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold text-fg">Tarix</h3>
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
