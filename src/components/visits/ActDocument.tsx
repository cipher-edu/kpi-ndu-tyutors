import { cn, formatDateTime, formatNumber } from "@/components/ui";
import type { ActView } from "@/server/visits";
import { KIND_LABEL } from "./labels";
import { QrCode } from "./QrCode";

/*
 * D-127: tashrif akti — YAGONA manba (Server Component): ilova ichida (tashrif modali "Akt" tabi, `/visits/[id]?tab=act`) va
 * A4 chop etish sahifasi (`/visits/[id]/act`) shu komponentni ishlatadi. `variant="app"` — tizim tokenlari (yorug'/qorong'i),
 * `variant="print"` — oq qog'oz ranglari. 390 px da: jadval → kartalar, QR pastga tushadi, gorizontal aylantirish yo'q.
 * Tarkib: sarlavha, №, holat (Haqiqiy/Bekor), QR, asosiy jadval, "Tashrif joyi" (o'nlik + GMS koordinata, ±m, fix vaqti,
 * masofa, nuqta manzili, Yandex havolasi — chop etishda to'liq URL), xarita vidjeti (z=17, marker), talaba(lar) manzili manba
 * belgisi bilan, suratlar (ruxsat bilan), imzo joylari, tekshirish havolasi.
 */

type Variant = "app" | "print";

const C = {
  app: {
    sheet: "rounded-card border border-line bg-surface p-4 text-fg sm:p-6",
    muted: "text-muted",
    line: "border-line-subtle",
    strong: "border-line-strong",
    link: "text-link hover:underline",
    frame: "border-line",
    valid: "border-success-line bg-success-soft text-success-fg",
    void: "border-danger-line bg-danger-soft text-danger-fg",
    th: "text-muted",
  },
  print: {
    sheet: "bg-white text-[#111]",
    muted: "text-[#555]",
    line: "border-[#e4e7ec]",
    strong: "border-[#111]",
    link: "text-[#1d4ed8] hover:underline",
    frame: "border-[#d0d5dd]",
    valid: "border-[#067647] text-[#067647]",
    void: "border-[#b42318] text-[#b42318]",
    th: "text-[#444]",
  },
} as const;

export function decisionText(view: ActView): string {
  const d = view.decision;
  if (d.status === "approved") return d.auto ? "Qabul qilindi — Tizim (avto-qabul shartlari bajarilgan)" : `Qabul qilindi — ${d.byName ?? "—"}`;
  if (d.status === "rejected") return `Rad etildi — ${d.byName ?? "—"}`;
  return "Ko'rib chiqilmoqda";
}

function Field({ label, children, c, testId }: { label: string; children: React.ReactNode; c: (typeof C)[Variant]; testId?: string }) {
  return (
    <div className={cn("grid gap-0.5 border-b py-1.5 sm:grid-cols-[176px_1fr] sm:gap-3 print:grid-cols-[44mm_1fr] print:gap-3", c.line)} data-testid={testId}>
      <dt className={cn("text-xs font-medium sm:text-sm print:text-sm", c.th)}>{label}</dt>
      <dd className="m-0 min-w-0 break-words text-sm">{children}</dd>
    </div>
  );
}

export type ActDocumentProps = {
  view: ActView;
  /** To'liq ochiq tekshirish URL'i (QR ichida va pastda). */
  verifyUrl: string | null;
  university: string;
  variant?: Variant;
  /** Ilova ichida: "Chop etish / PDF" va "QR tekshiruvi" tugmalari (chop etishda yashiriladi). */
  actions?: React.ReactNode;
};

export function ActDocument({ view, verifyUrl, university, variant = "app", actions }: ActDocumentProps) {
  const c = C[variant];
  const v = view.visit;
  const p = view.place;
  const decision = decisionText(view);
  const voided = view.status === "void";

  if (!view.act) {
    return (
      <section className={cn(c.sheet, variant === "print" && "rounded-md border p-4", variant === "print" && c.frame)} data-testid="act-missing">
        <h2 className="m-0 text-base font-semibold">Akt hali berilmagan</h2>
        <p className={cn("mt-2 text-sm", c.muted)}>
          {view.missingReason}. Joriy holat: {decision}.
        </p>
      </section>
    );
  }

  return (
    <article className={cn("relative flex flex-col gap-4", c.sheet)} data-testid="act" data-status={view.status}>
      {actions ? <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div> : null}
      {voided ? (
        <div className={cn("rounded-md border-2 p-3 text-center text-base font-bold uppercase tracking-wide sm:text-lg", c.void)} data-testid="act-void">
          Bekor qilingan — tashrif {view.decision.status === "rejected" ? "rad etilgan" : "qabul qilinmagan yoki o'chirilgan"}
        </div>
      ) : null}

      <header className="flex flex-col items-start justify-between gap-4 sm:flex-row print:flex-row">
        <div className="min-w-0">
          <p className="m-0 text-xs font-semibold uppercase tracking-wide">{university}</p>
          <h2 className="m-0 mt-2 text-lg font-bold sm:text-xl">Talaba yashash joyiga tashrif akti</h2>
          <p className="m-0 mt-1 text-sm">
            №{" "}
            <b className="te-num" data-testid="act-number">
              {view.act.number}
            </b>
            <span className={c.muted}>{` · berilgan ${formatDateTime(view.act.createdAt)}`}</span>
          </p>
          <p className="m-0 mt-2">
            <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", voided ? c.void : c.valid)} data-testid="act-status">
              {voided ? "Bekor qilingan" : "Haqiqiy"}
            </span>
          </p>
        </div>
        {verifyUrl ? (
          <figure className="m-0 flex shrink-0 flex-col items-center gap-1 self-center sm:self-start print:self-start">
            <span className="rounded bg-white p-1">
              <QrCode text={verifyUrl} size={variant === "print" ? 132 : 120} label={`Aktni tekshirish: ${view.act.number}`} />
            </span>
            <figcaption className={cn("max-w-[150px] text-center text-[10px] leading-tight", c.muted)}>Haqiqiyligini tekshirish: QR kodni skanerlang</figcaption>
          </figure>
        ) : null}
      </header>

      <dl className="m-0">
        <Field c={c} label="Tashrif sanasi">
          <span className="te-num">{formatDateTime(v.visitedAt)}</span>
        </Field>
        <Field c={c} label="Tashrif turi">
          {KIND_LABEL[v.kind] ?? v.kind}
        </Field>
        <Field c={c} label="Tyutor">
          {v.tutorName}
        </Field>
        <Field c={c} label="Fakultet">
          {v.facultyName ?? "—"}
        </Field>
        <Field c={c} label="Kiritilish">
          {v.offline ? "Internetsiz yozilgan, keyin yuborilgan (qo'lda tekshirilgan)" : "Joyida, onlayn"}
        </Field>
        <Field c={c} label="Qaror">{`${decision}${view.decision.at ? `, ${formatDateTime(view.decision.at)}` : ""}${view.decision.note ? ` — ${view.decision.note}` : ""}`}</Field>
      </dl>

      <section className="flex flex-col gap-2 break-inside-avoid" data-testid="act-place">
        <h3 className="m-0 text-base font-semibold">Tashrif joyi</h3>
        {!p ? (
          <p className={cn("m-0 text-sm", c.muted)}>Onlayn / joylashuvsiz tashrif — GPS nuqtasi yo&apos;q.</p>
        ) : (
          <>
            <dl className="m-0">
              <Field c={c} label="Koordinata (o'nlik)">
                <span className="te-num" data-testid="act-coords">
                  {p.decimal}
                </span>
              </Field>
              <Field c={c} label="Koordinata (GMS)">
                <span className="te-num" data-testid="act-coords-dms">
                  {p.dms}
                </span>
              </Field>
              <Field c={c} label="GPS aniqligi">
                <span className="te-num">{p.accuracyM != null ? `±${formatNumber(p.accuracyM)} m` : "noma'lum"}</span>
              </Field>
              <Field c={c} label="GPS fix vaqti">
                <span className="te-num">{p.takenAt ? formatDateTime(p.takenAt) : "—"}</span>
              </Field>
              <Field c={c} label="Talaba manzilidan">
                {p.distanceKm != null ? <span className="te-num">{`~${formatNumber(p.distanceKm)} km`}</span> : <span className={c.muted}>Talaba manzil koordinatasi yo&apos;q</span>}
              </Field>
              <Field c={c} label="Nuqta manzili" testId="act-point-address">
                {p.pointAddress.text ? (
                  <span>
                    {p.pointAddress.text}
                    <span className={cn("ml-1 text-xs", c.muted)}>{`(Yandex Geocoder${p.pointAddress.shortened ? ", qisqartirilgan" : ""})`}</span>
                  </span>
                ) : (
                  <span className={cn("text-sm", c.muted)}>{p.pointAddress.note}</span>
                )}
              </Field>
              <Field c={c} label="Xaritada">
                <a className={cn("font-medium print:hidden", c.link)} href={p.yandexUrl} target="_blank" rel="noopener noreferrer" data-testid="act-yandex-link">
                  Yandex Xaritada ochish
                </a>
                <span className="hidden print:inline">Yandex Xaritada ochish: </span>
                <span className={cn("hidden break-all text-xs print:inline", c.muted)} data-testid="act-yandex-url">
                  {p.yandexUrl}
                </span>
              </Field>
            </dl>
            <iframe
              title="Tashrif nuqtasi xaritada"
              src={p.widgetUrl}
              className={cn("h-56 w-full rounded border sm:h-64 print:h-[70mm]", c.frame)}
              sandbox="allow-scripts allow-same-origin"
              loading="lazy"
              referrerPolicy="no-referrer"
              data-testid="act-map"
            />
          </>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-base font-semibold">{`Talaba${view.students.length > 1 ? `lar (xonadon, ${view.students.length})` : ""} va manzil`}</h3>
        <p className={cn("m-0 text-xs", c.muted)}>
          {view.addressFull ? "Manzil manbasi: ERP yashash ma'lumoti → HEMIS → viloyat/tuman." : "Manzil qisqartirilgan (to'liq manzil — talaba sezgir ma'lumotiga ruxsat bilan)."}
        </p>
        <table className="hidden w-full border-collapse text-sm sm:table print:table" data-testid="act-students">
          <thead>
            <tr className={cn("border-b-2 text-left", c.strong)}>
              <th className="py-1 pr-2">№</th>
              <th className="py-1 pr-2">F.I.O.</th>
              <th className="py-1 pr-2">Guruh</th>
              <th className="py-1 pr-2">Manzil</th>
              <th className="py-1">Holat</th>
            </tr>
          </thead>
          <tbody>
            {view.students.map((s, i) => (
              <tr key={s.visitId} className={cn("border-b align-top", c.line)}>
                <td className="te-num py-1 pr-2">{i + 1}</td>
                <td className="py-1 pr-2">{s.fullName}</td>
                <td className="py-1 pr-2">{s.groupName ?? "—"}</td>
                <td className="py-1 pr-2">
                  {s.address ?? "—"}
                  {s.addressSourceLabel ? (
                    <span className={cn("block text-xs", c.muted)} data-testid="act-address-source">
                      {`Manba: ${s.addressSourceLabel}`}
                    </span>
                  ) : null}
                </td>
                <td className="py-1">{s.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ol className="m-0 flex list-none flex-col gap-2 p-0 sm:hidden print:hidden" data-testid="act-students-list">
          {view.students.map((s, i) => (
            <li key={s.visitId} className={cn("rounded-md border p-2.5 text-sm", c.frame)}>
              <p className="m-0 font-medium">{`${i + 1}. ${s.fullName}`}</p>
              <p className={cn("m-0 text-xs", c.muted)}>{`${s.groupName ?? "—"} · ${s.status}`}</p>
              <p className="m-0 mt-1">{s.address ?? "—"}</p>
              {s.addressSourceLabel ? <p className={cn("m-0 text-xs", c.muted)}>{`Manba: ${s.addressSourceLabel}`}</p> : null}
            </li>
          ))}
        </ol>
      </section>

      {view.photos?.length ? (
        <section className="flex flex-col gap-2 break-inside-avoid">
          <h3 className="m-0 text-base font-semibold">Jonli kamera suratlari</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 print:grid-cols-3" data-testid="act-photos">
            {view.photos.map((ph) => (
              <figure key={ph.id} className="m-0">
                {/* eslint-disable-next-line @next/next/no-img-element -- ruxsat va audit API orqali, optimizatsiyasiz */}
                <img
                  src={`/api/v1/visits/${v.id}/files/${ph.id}?inline=1`}
                  alt={`Surat ${ph.capturedAt ? formatDateTime(ph.capturedAt) : ""}`}
                  loading="lazy"
                  className={cn("h-32 w-full rounded border object-cover", c.frame)}
                />
                {ph.capturedAt ? <figcaption className={cn("te-num text-[10px]", c.muted)}>{formatDateTime(ph.capturedAt)}</figcaption> : null}
              </figure>
            ))}
          </div>
        </section>
      ) : view.photos === null ? (
        <p className={cn("m-0 text-xs", c.muted)}>Suratlar — ko&apos;rish huquqi bilan (talaba sezgir ma&apos;lumoti).</p>
      ) : null}

      <footer className="mt-4 grid grid-cols-1 gap-6 text-sm sm:grid-cols-2 sm:gap-8 print:grid-cols-2 print:gap-8 break-inside-avoid">
        <div>
          <p className="m-0">Tyutor: {v.tutorName}</p>
          <p className={cn("m-0 mt-6 border-t pt-1 text-xs", c.strong)}>imzo</p>
        </div>
        <div>
          <p className="m-0">Tasdiqladi: {view.decision.auto ? "Tizim (avto-qabul)" : (view.decision.byName ?? "—")}</p>
          <p className={cn("m-0 mt-6 border-t pt-1 text-xs", c.strong)}>imzo</p>
        </div>
      </footer>
      <p className={cn("m-0 text-[10px]", c.muted)}>Akt tizimda avtomatik yaratilgan. Haqiqiyligi QR kod orqali tekshiriladi: {verifyUrl ? <span className="break-all">{verifyUrl}</span> : null}</p>
    </article>
  );
}
