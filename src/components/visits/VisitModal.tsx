import Link from "next/link";
import { Badge, formatDateTime, formatNumber, StatusPill } from "@/components/ui";
import { reviewVisitsAction } from "@/app/(app)/visits/actions";
import type { VisitHistoryItem } from "@/server/visits";
import { GEO_FLAG_LABEL, KIND_LABEL, REVIEW_FLAG_LABEL, REVIEW_STATUS_LABEL, REVIEW_STATUS_TONE } from "./labels";
import { ReviewPanel } from "./ReviewControls";
import { NextVisitLink, PhotoGallery, VisitMapBox, VisitModalShell, type GalleryPhoto } from "./VisitModalShell";
import type { MapPoint } from "./mapWidget";
import type { VisitModalData } from "./visitModal.server";
import { tabClasses, tabListClasses } from "@/components/ui/tabStyles";
import { ActPanel } from "./ActPanel";
import type { ActDocData } from "./act.server";

/** D-127: modal tablari — "Tafsilot" | "Akt" (URL holati; `replace`, sahifa aylanmaydi). */
export type VisitModalTabs = {
  value: "info" | "act";
  infoHref: string;
  actHref: string;
};

function ModalTabs({ tabs, approved }: { tabs: VisitModalTabs; approved: boolean }) {
  const items = [
    { id: "info" as const, label: "Tafsilot", href: tabs.infoHref },
    {
      id: "act" as const,
      label: approved ? "Akt" : "Akt (tasdiqlangach)",
      href: tabs.actHref,
    },
  ];
  return (
    <nav aria-label="Tashrif bo'limlari" className={tabListClasses("line", "scroll")} data-testid="visit-modal-tabs">
      {items.map((it) => (
        <Link
          key={it.id}
          href={it.href}
          replace
          scroll={false}
          aria-current={tabs.value === it.id ? "page" : undefined}
          className={tabClasses("line", "md", tabs.value === it.id)}
          data-testid={`visit-tab-${it.id}`}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/*
 * D-124: tashrif modali (Server Component) — tyutor sahifasi "Tashriflari" va `/visits` ro'yxati uchun umumiy.
 * Pastda mavjud `ReviewPanel` (qabul / rad etish, xonadon — butun yoki faqat shu talaba); qarordan keyin `router.refresh()`
 * modalni, ro'yxatni va sonlarni yangilaydi.
 */

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 py-1.5 sm:grid-cols-[160px_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-sm text-fg">{children}</dd>
    </div>
  );
}

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-2 border-t border-line-subtle pt-3" data-testid={testId}>
      <h3 className="m-0 text-sm font-semibold text-fg">{title}</h3>
      {children}
    </section>
  );
}

/** "Jonli kamera · 14:05 · ±12 m" (VisitFiles bilan bir xil; client modulidan serverda chaqirib bo'lmaydi). */
function liveCameraLabel(f: { source: string | null; takenAt: string | null; captureAccuracyM: number | null }): string | null {
  if (f.source !== "live_camera") return null;
  const parts = ["Jonli kamera"];
  if (f.takenAt) parts.push(formatDateTime(f.takenAt).slice(-5));
  if (f.captureAccuracyM != null) parts.push(`±${formatNumber(f.captureAccuracyM)} m`);
  return parts.join(" · ");
}

const st = (s: string | null) => (s ? (REVIEW_STATUS_LABEL[s] ?? s) : "—");

function historyText(h: VisitHistoryItem): string {
  if (h.kind === "create") return "Tashrif kiritildi";
  if (h.kind === "update") return "Tyutor tahrirladi";
  return `Qaror: ${st(h.from)} → ${st(h.to)}`;
}

/** Shubhali belgilar (tushuntirish bilan): joylashuv, avto-qabul qilinmaslik sabablari, surat belgilari. */
export function suspicionList(d: VisitModalData): string[] {
  const { v, files } = d;
  const out: string[] = v.geoFlags.map((f) => GEO_FLAG_LABEL[f] ?? f);
  if (v.far && v.distanceKm != null) out.push(`Tashrif nuqtasi talaba manzilidan ~${formatNumber(v.distanceKm)} km uzoqda`);
  if (v.geo?.accuracyM != null && v.geo.accuracyM > 100) out.push(`GPS aniqligi past (±${formatNumber(v.geo.accuracyM)} m)`);
  if (v.photoStatus === "missing") out.push("Fotosiz: 24 soat ichida jonli surat yuklanmagan");
  for (const f of files.items) {
    if (f.captureFlags.includes("photo_far")) out.push(`Surat tashrif nuqtasidan uzoqda olingan${f.captureDistanceM != null ? ` (~${formatNumber(f.captureDistanceM)} m)` : ""}`);
    if (f.captureFlags.includes("photo_no_gps")) out.push("Surat GPS'siz olingan");
    if (f.takenSuspicious) out.push("Surat vaqti tashrif vaqtidan 48 soatdan ko'p farq qiladi");
  }
  return [...new Set(out)];
}

export function VisitModal({ data, closeHref, nextHref, tabs, act = null }: { data: VisitModalData; closeHref: string; nextHref: string | null; tabs?: VisitModalTabs; act?: ActDocData | null }) {
  const { v, files, household, history, lockedBy, own, canDecide } = data;
  const points: MapPoint[] = [];
  if (v.geo) points.push({ lat: v.geo.lat, lng: v.geo.lng, accuracyM: v.geo.accuracyM, label: "Tashrif nuqtasi", tone: "visit" });
  if (v.geo && v.studentGeo) points.push({ lat: v.studentGeo.lat, lng: v.studentGeo.lng, label: "Talaba manzili (HEMIS)", tone: "student" });
  const acc = v.geo?.accuracyM ?? null;
  const photos: GalleryPhoto[] = files.items
    .filter((f) => f.kind === "photo")
    .map((f) => ({
      id: f.id,
      name: f.name,
      caption: liveCameraLabel(f) ?? (f.takenAt ? `olingan ${formatDateTime(f.takenAt)}` : null),
      warn: [...(f.captureFlags.includes("photo_far") ? ["Boshqa joyda olingan"] : []), ...(f.captureFlags.includes("photo_no_gps") ? ["GPS'siz"] : []), ...(f.takenSuspicious ? ["Vaqt farqi > 48 soat"] : [])],
    }));
  const acts = files.items.filter((f) => f.kind === "act");
  const sus = suspicionList(data);
  const lc = v.livingCheck;
  const hist = [...history];
  if (v.review.auto && v.review.at && v.review.status === "approved") hist.push({ at: v.review.at, kind: "review", actorName: "Tizim (avto-qabul)", from: "pending", to: "approved", note: null });
  hist.sort((a, b) => a.at.localeCompare(b.at));

  const footer = (
    <div className="flex w-full flex-col gap-3" data-testid="visit-modal-footer">
      {canDecide ? <ReviewPanel action={reviewVisitsAction} visitId={v.id} status={v.review.status} human={v.review.human} householdSize={v.householdSize} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap gap-3">
          <Link href={`/visits/${v.id}`} className="text-sm font-medium text-link hover:underline">
            To&apos;liq sahifada ochish
          </Link>
          {v.review.status === "approved" && tabs && tabs.value !== "act" ? (
            // D-127: akt ilova ichida (modal "Akt" tabi); chop etish — tab ichidagi alohida tugma
            <Link href={tabs.actHref} replace scroll={false} className="text-sm font-medium text-link hover:underline" data-testid="visit-act-link">
              Aktni ko&apos;rish
            </Link>
          ) : v.review.status === "approved" && !tabs ? (
            <a href={`/visits/${v.id}/act`} target="_blank" rel="noopener" className="text-sm font-medium text-link hover:underline" data-testid="visit-act-link">
              Akt (chop etish)
            </a>
          ) : null}
        </span>
        {nextHref ? (
          <NextVisitLink href={nextHref} left={data.pendingLeft} />
        ) : data.canReview ? (
          <span className="text-xs text-muted">Navbatda boshqa ko&apos;rib chiqilmagan tashrif yo&apos;q</span>
        ) : null}
      </div>
    </div>
  );

  return (
    <VisitModalShell title={`Tashrif: ${v.studentName}`} description={`${formatDateTime(v.visitedAt)} · ${KIND_LABEL[v.kind] ?? v.kind}`} closeHref={closeHref} footer={footer}>
      {tabs ? <ModalTabs tabs={tabs} approved={v.review.status === "approved"} /> : null}
      {tabs?.value === "act" ? (
        <div className="pt-3" data-testid="visit-act-tab">
          <ActPanel data={act} />
        </div>
      ) : (
        <div className="flex flex-col gap-3 pt-1">
          <div className="flex flex-col gap-1.5" data-testid="review-status">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill label={REVIEW_STATUS_LABEL[v.review.status] ?? v.review.status} tone={REVIEW_STATUS_TONE[v.review.status] ?? "neutral"} />
              {v.review.status === "approved" && v.review.auto ? (
                <Badge tone="neutral" size="sm">
                  Avto-qabul (shartlar bajarilgan)
                </Badge>
              ) : null}
              {v.review.at && (v.review.human || v.review.auto) ? (
                <span className="text-xs text-muted">{`${v.review.byName ? `${v.review.byName} · ` : ""}${formatDateTime(v.review.at)}`}</span>
              ) : null}
            </div>
            {v.review.note ? (
              <p className={`m-0 text-sm ${v.review.status === "rejected" ? "text-danger-fg" : "text-fg"}`}>{`${v.review.status === "rejected" ? "Rad etish sababi" : "Izoh"}: ${v.review.note}`}</p>
            ) : null}
            {v.review.status === "pending" && v.review.flags.length ? (
              <p className="m-0 text-xs text-muted">{`Avtomatik qabul qilinmadi: ${v.review.flags.map((f) => REVIEW_FLAG_LABEL[f] ?? f).join("; ")}.`}</p>
            ) : null}
            {own && v.review.status === "pending" ? (
              <p className="m-0 text-xs text-muted">Tashrif dekanat/komissiya tomonidan ko&apos;rib chiqiladi. KPI&apos;da faqat qabul qilingan tashriflar hisoblanadi.</p>
            ) : null}
            {lockedBy ? <p className="m-0 text-xs text-muted">{`"${lockedBy}" yopilgan — qarorni o'zgartirib bo'lmaydi.`}</p> : null}
          </div>

          <Section title={household.length ? `Talabalar (xonadon: ${formatNumber(v.householdSize)} talaba)` : "Talaba"} testId="visit-students">
            {household.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {household.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <Link href={`/students/${h.studentId}`} className={h.id === v.id ? "font-medium text-fg hover:underline" : "text-link hover:underline"}>
                      {h.studentName}
                    </Link>
                    <StatusPill label={REVIEW_STATUS_LABEL[h.review.status] ?? h.review.status} tone={REVIEW_STATUS_TONE[h.review.status] ?? "neutral"} size="sm" />
                    {h.distanceKm != null ? <span className="text-xs text-muted">{`manzildan ~${formatNumber(h.distanceKm)} km${h.far ? " (uzoq)" : ""}`}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Link href={`/students/${v.studentId}`} className="text-sm font-medium text-fg hover:underline">
                {v.studentName}
              </Link>
            )}
          </Section>

          <Section title="Tashrif ma'lumotlari">
            <dl className="m-0 divide-y divide-line-subtle">
              {own ? null : <Row label="Tyutor">{v.tutorName}</Row>}
              <Row label="Sana, vaqt">
                <span className="te-num">{formatDateTime(v.visitedAt)}</span>
              </Row>
              <Row label="Turi">{KIND_LABEL[v.kind] ?? v.kind}</Row>
              <Row label="GPS aniqligi">
                {!v.geo ? (
                  <Badge tone="neutral" size="sm">
                    Joylashuvsiz
                  </Badge>
                ) : (
                  <span className="te-num">{`${acc == null ? "noma'lum" : `±${formatNumber(acc)} m (${acc <= 100 ? "aniq" : acc <= 1000 ? "o'rtacha" : "past"})`}${v.geo.takenAt ? ` · GPS vaqti ${formatDateTime(v.geo.takenAt)}` : ""}`}</span>
                )}
              </Row>
              <Row label="Masofa">
                {v.distanceKm == null ? (
                  <span className="text-muted">{v.geo ? "Talaba manzil koordinatasi yo'q" : "—"}</span>
                ) : v.far ? (
                  <Badge tone="warning" size="sm" icon="alert">{`Uzoq ~${formatNumber(v.distanceKm)} km`}</Badge>
                ) : (
                  `Talaba manzilidan ~${formatNumber(v.distanceKm)} km`
                )}
              </Row>
              <Row label="Natija">{v.result ?? "—"}</Row>
              <Row label="Izoh">{v.note ?? "—"}</Row>
            </dl>
          </Section>

          <Section title="Shubhali belgilar" testId="visit-suspicion">
            {sus.length ? (
              <ul className="m-0 list-disc pl-5 text-sm text-warning-fg">
                {sus.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted">Shubhali belgi yo&apos;q.</p>
            )}
          </Section>

          {points.length ? (
            <Section title="Xaritada">
              <VisitMapBox points={points} height={260} />
            </Section>
          ) : null}

          <Section title={`Jonli kamera suratlari (${formatNumber(photos.length)})`}>
            {!photos.length ? (
              <p className="m-0 text-sm text-muted">Surat yo&apos;q.</p>
            ) : files.canView ? (
              <>
                <PhotoGallery visitId={v.id} photos={photos} />
                <p className="m-0 text-2xs text-subtle">Har bir ko&apos;rish jurnalga yoziladi.</p>
              </>
            ) : (
              <p className="m-0 text-sm text-muted">{`${formatNumber(photos.length)} ta surat bor — ko'rish uchun talaba sezgir ma'lumotiga ruxsat kerak.`}</p>
            )}
          </Section>

          <Section title="Yuklangan akt fayli">
            {acts.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {acts.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 truncate" title={f.name}>{f.name}</span>
                    {files.canView ? (
                      <a className="font-medium text-link hover:underline" href={`/api/v1/visits/${v.id}/files/${f.id}?inline=1`} target="_blank" rel="noopener noreferrer">
                        Ochish
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted">Akt biriktirilmagan.</p>
            )}
          </Section>

          <Section title="Yashash sharoiti">
            {!lc ? (
              <p className="m-0 text-sm text-muted">Tashrifda yashash joyi tekshirilmagan.</p>
            ) : (
              <div className="flex flex-col gap-1">
                <Badge tone={lc.confirmed ? "success" : "warning"} size="sm" icon={lc.confirmed ? "check" : "alert"}>
                  {lc.confirmed ? "HEMIS ma'lumoti tasdiqlandi" : "Farq qayd etildi"}
                </Badge>
                <dl className="m-0 divide-y divide-line-subtle">
                  {v.living.map((r) => (
                    <Row key={r.label} label={r.label}>
                      {r.after && r.after !== r.before ? `${r.before ?? "—"} → ${r.after}` : (r.before ?? "—")}
                    </Row>
                  ))}
                  {!lc.confirmed && lc.changes?.note ? <Row label="Farq izohi">{lc.changes.note}</Row> : null}
                </dl>
              </div>
            )}
          </Section>

          <Section title="Tarix" testId="visit-history">
            {hist.length ? (
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                {hist.map((h, i) => (
                  <li key={`${h.at}-${i}`} className="flex flex-col text-sm">
                    <span className="text-fg">
                      {historyText(h)}
                      {h.actorName ? <span className="text-muted">{` — ${h.actorName}`}</span> : null}
                    </span>
                    <span className="te-num text-xs text-muted">{formatDateTime(h.at)}</span>
                    {h.note ? <span className="text-xs text-muted">{`Sabab/izoh: ${h.note}`}</span> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="m-0 text-sm text-muted">Tarix yozuvi yo&apos;q.</p>
            )}
          </Section>
        </div>
      )}
    </VisitModalShell>
  );
}
