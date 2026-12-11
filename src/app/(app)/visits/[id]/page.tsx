import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasPermission, requirePageUser } from "@/server/auth";
import { parseListQuery } from "@/server/http/query";
import { getVisit, issueCaptureToken, listVisitFiles, listVisits, lockedPeriodOf, VISIT_EDIT_WINDOW_MS, VISIT_LIST_OPTIONS, type VisitDetail } from "@/server/visits";
import { Alert, Badge, ButtonLink, Card, formatDateTime, formatNumber, LinkTabs, PageHeader, StatusPill } from "@/components/ui";
import { ActPanel } from "@/components/visits/ActPanel";
import { loadActDocument } from "@/components/visits/act.server";
import { REVIEW_FLAG_LABEL, REVIEW_STATUS_LABEL, REVIEW_STATUS_TONE } from "@/components/visits/labels";
import { ReviewPanel } from "@/components/visits/ReviewControls";
import { reviewVisitsAction } from "../actions";
import { KIND_LABEL } from "@/components/visits/labels";
import { VisitFiles } from "@/components/visits/VisitFiles";
import { YandexMap, type MapPoint } from "@/components/visits/YandexMap";
import { GEO_FLAG_LABEL } from "@/components/visits/labels";

export const metadata: Metadata = { title: "Tashrif" };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if ((e as { code?: string })?.code === "NOT_FOUND") notFound();
    throw e;
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2 sm:grid-cols-[180px_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-sm text-fg">{children}</dd>
    </div>
  );
}

function geoText(v: VisitDetail): React.ReactNode {
  if (!v.geo) return <Badge tone="neutral" size="sm">Joylashuvsiz</Badge>;
  const acc = v.geo.accuracyM;
  const q = acc == null ? null : acc <= 100 ? "Aniq" : acc <= 1000 ? "O'rtacha aniqlik" : "Past aniqlik";
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone={acc != null && acc > 1000 ? "warning" : "success"} size="sm" icon="check">
        {q ? `${q}${acc != null ? ` ±${formatNumber(acc)} m` : ""}` : "Joylashuv bor"}
      </Badge>
      {v.far && v.distanceKm != null ? (
        <Badge tone="warning" size="sm" icon="alert">{`Uzoq ~${formatNumber(v.distanceKm)} km`}</Badge>
      ) : v.distanceKm != null ? (
        <span className="text-xs text-muted">{`Talaba manzilidan ~${formatNumber(v.distanceKm)} km`}</span>
      ) : null}
    </span>
  );
}

/**
 * `/visits/[id]` — tashrif tafsiloti (D-94, I-QZ10): maydonlar, joylashuv sifati va "uzoq" belgisi (3 km), yashash tekshiruvi,
 * fayllar (foto/akt). Scope — `visits.read` (boshqa scope → 404). Tahrir/o'chirish havolasi — faqat muallif, 24 soat ichida.
 */
export default async function VisitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  // D-127: "Tafsilot | Akt" bo'limlari (`?tab=act` — akt ilova ichida, chop etish alohida tugma).
  const actTab = (await searchParams).tab === "act";
  const ctx = await requirePageUser("visits.read", `/visits/${id}`);
  if (!UUID_RE.test(id)) notFound();
  const v = await load(getVisit(ctx, id));
  const files = await load(listVisitFiles(ctx, id));
  // D-120: xonadon tashrifi — shu xonadondagi boshqa talabalar qatorlari (scope ichida).
  const household =
    v.householdId && v.householdSize > 1
      ? (await listVisits(ctx, parseListQuery(new URLSearchParams({ "filter[householdId]": v.householdId, size: "50", sort: "studentName" }), VISIT_LIST_OPTIONS), { from: new Date(0), to: new Date(Date.now() + 86_400_000) })).items
      : [];
  const own0 = !!ctx.tutorId && v.tutorId === ctx.tutorId;
  const lockedBy = await lockedPeriodOf(new Date(v.visitedAt));
  const canDecide = hasPermission(ctx, "visits.review") && !own0 && !lockedBy;
  const points: MapPoint[] = [];
  if (v.geo) points.push({ lat: v.geo.lat, lng: v.geo.lng, accuracyM: v.geo.accuracyM, label: "Tashrif nuqtasi", tone: "visit" });
  if (v.geo && v.studentGeo) points.push({ lat: v.studentGeo.lat, lng: v.studentGeo.lng, label: "Talaba manzili (HEMIS)", tone: "student" });
  const own = !!ctx.tutorId && v.tutorId === ctx.tutorId;
  const editUntil = new Date(new Date(v.createdAt).getTime() + VISIT_EDIT_WINDOW_MS).toISOString();
  const lc = v.livingCheck;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Tashrif: ${v.studentName}`}
        description={`${formatDateTime(v.visitedAt)} · ${KIND_LABEL[v.kind] ?? v.kind}`}
        meta={
          <Link href="/visits" className="text-sm font-medium text-link hover:underline">
            ← {own ? "Tashriflarim" : "Tashriflar"}
          </Link>
        }
        actions={
          v.canEdit || v.review.status === "approved" ? (
            <span className="flex flex-wrap gap-2">
              {v.review.status === "approved" && !actTab ? (
                // D-127: akt ilova ichida ("Akt" bo'limi)
                <ButtonLink href={`/visits/${v.id}?tab=act`} variant="secondary" size="sm" iconLeft="fileText" data-testid="visit-act-link">
                  Aktni ko&apos;rish
                </ButtonLink>
              ) : null}
              {v.canEdit ? (
                <ButtonLink href={`/visits/${v.id}/edit`} variant="secondary" size="sm" iconLeft="edit">
                  {v.canDelete ? "Tahrirlash / o'chirish" : "Tahrirlash"}
                </ButtonLink>
              ) : null}
            </span>
          ) : undefined
        }
      />
      <LinkTabs
        aria-label="Tashrif bo'limlari"
        value={actTab ? "act" : "info"}
        items={[
          { id: "info", label: "Tafsilot", href: `/visits/${v.id}` },
          {
            id: "act",
            label: v.review.status === "approved" ? "Akt" : "Akt (tasdiqlangach)",
            href: `/visits/${v.id}?tab=act`,
          },
        ]}
      />
      {actTab ? (
        <div className="max-w-4xl" data-testid="visit-act-tab">
          <ActPanel data={await loadActDocument(ctx, v.id)} />
        </div>
      ) : (
        <>
          {own && v.canEdit ? (
            <Alert tone="info">{`Tashrifni ${formatDateTime(editUntil)} gacha tahrirlash yoki o'chirish mumkin.`}</Alert>
          ) : own && v.source === "erp" ? (
            <Alert tone="neutral">Tashrifni faqat 24 soat ichida tahrirlash mumkin</Alert>
          ) : null}
          <Card title="Tasdiqlash">
            <div className="flex flex-col gap-3" data-testid="review-status">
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
                <div>
                  <p className="m-0 text-xs text-muted">Avtomatik qabul qilinmadi, chunki:</p>
                  <ul className="m-0 list-disc pl-4 text-xs text-muted">
                    {v.review.flags.map((f) => (
                      <li key={f}>{REVIEW_FLAG_LABEL[f] ?? f}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {v.review.status === "pending" && own0 ? (
                <p className="m-0 text-xs text-muted">Tashrif dekanat/komissiya tomonidan ko&apos;rib chiqiladi. KPI&apos;da faqat qabul qilingan tashriflar hisoblanadi.</p>
              ) : null}
              {lockedBy ? <p className="m-0 text-xs text-muted">{`"${lockedBy}" yopilgan — qarorni o'zgartirib bo'lmaydi.`}</p> : null}
              {canDecide ? <ReviewPanel action={reviewVisitsAction} visitId={v.id} status={v.review.status} human={v.review.human} householdSize={v.householdSize} /> : null}
              {household.length ? (
                <div className="border-t border-line-subtle pt-3">
                  <p className="m-0 mb-1 text-sm font-medium text-fg">{`Xonadon tashrifi: ${formatNumber(v.householdSize)} talaba (GPS, vaqt va suratlar umumiy)`}</p>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {household.map((h) => (
                      <li key={h.id} className="flex flex-wrap items-center gap-2 text-sm">
                        {h.id === v.id ? (
                          <span className="font-medium text-fg">{h.studentName}</span>
                        ) : (
                          <Link href={`/visits/${h.id}`} className="text-link hover:underline">
                            {h.studentName}
                          </Link>
                        )}
                        <StatusPill label={REVIEW_STATUS_LABEL[h.review.status] ?? h.review.status} tone={REVIEW_STATUS_TONE[h.review.status] ?? "neutral"} size="sm" />
                        {h.distanceKm != null ? <span className="text-xs text-muted">{`manzildan ~${formatNumber(h.distanceKm)} km${h.far ? " (uzoq)" : ""}`}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </Card>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card title="Tashrif ma'lumotlari">
              <dl className="m-0 divide-y divide-line">
                <Row label="Talaba">
                  <Link href={`/students/${v.studentId}`} className="font-medium text-fg hover:underline">
                    {v.studentName}
                  </Link>
                </Row>
                {own ? null : <Row label="Tyutor">{v.tutorName}</Row>}
                <Row label="Sana, vaqt">
                  <span className="te-num">{formatDateTime(v.visitedAt)}</span>
                </Row>
                <Row label="Turi">{KIND_LABEL[v.kind] ?? v.kind}</Row>
                <Row label="Natija">{v.result ?? "—"}</Row>
                <Row label="Izoh">{v.note ?? "—"}</Row>
                <Row label="Joylashuv">{geoText(v)}</Row>
                {v.geo?.takenAt ? (
                  <Row label="GPS vaqti">
                    <span className="te-num">{formatDateTime(v.geo.takenAt)}</span>
                  </Row>
                ) : null}
                {v.geoFlags.length ? (
                  <Row label="Joylashuv tekshiruvi">
                    <span className="flex flex-col gap-1" data-testid="geo-flags">
                      <Badge tone="warning" size="sm" icon="alert">
                        Shubhali
                      </Badge>
                      <ul className="m-0 list-disc pl-4 text-xs text-muted">
                        {v.geoFlags.map((f) => (
                          <li key={f}>{GEO_FLAG_LABEL[f] ?? f}</li>
                        ))}
                      </ul>
                    </span>
                  </Row>
                ) : null}
                {v.photoStatus && v.photoStatus !== "ok" ? (
                  <Row label="Suratlar">
                    <Badge tone={v.photoStatus === "missing" ? "danger" : "warning"} size="sm" icon="alert">
                      {v.photoStatus === "missing" ? "Fotosiz: 24 soat ichida surat yuklanmagan" : "Foto kutilmoqda (24 soat ichida yuklang)"}
                    </Badge>
                  </Row>
                ) : null}
                <Row label="Manba">{v.source === "hemis" ? "HEMIS" : "ERP"}</Row>
                <Row label="Kiritilgan">
                  <span className="te-num">{formatDateTime(v.createdAt)}</span>
                </Row>
              </dl>
            </Card>
            <Card title="Yashash joyi tekshiruvi">
              {!lc ? (
                <p className="m-0 text-sm text-muted">Tashrifda yashash joyi tekshirilmagan.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  <Badge tone={lc.confirmed ? "success" : "warning"} size="sm" icon={lc.confirmed ? "check" : "alert"}>
                    {lc.confirmed ? "HEMIS ma'lumoti tasdiqlandi" : "Farq qayd etildi"}
                  </Badge>
                  <dl className="m-0 divide-y divide-line">
                    {v.living.map((r) => (
                      <Row key={r.label} label={r.label}>
                        {r.after && r.after !== r.before ? `${r.before ?? "—"} → ${r.after}` : (r.before ?? "—")}
                      </Row>
                    ))}
                    {!lc.confirmed && lc.changes?.note ? <Row label="Farq izohi">{lc.changes.note}</Row> : null}
                  </dl>
                </div>
              )}
            </Card>
          </div>
          {points.length ? (
            <Card title="Xaritada">
              {/* D-118: tafsilotda doim kalitsiz bepul vidjet (JS API bepul tarifi 100 so'rov/sutka — faqat formaga). */}
              <YandexMap apiKey={null} points={points} height={320} label="Tashrif nuqtasi xaritada" />
              {v.distanceKm != null ? <p className="m-0 mt-2 text-sm text-muted">{`Tashrif nuqtasidan talaba manziligacha ~${formatNumber(v.distanceKm)} km${v.far ? " (uzoq)" : ""}`}</p> : null}
            </Card>
          ) : null}
          <Card title="Fayllar (foto, akt)">
            {/* D-119: bir martalik capture token (foydalanuvchi + shu tashrif, 24 soat) — faqat muallif surat qo'sha olsa. */}
            <VisitFiles visitId={v.id} data={files} captureToken={files.canAdd.photo ? issueCaptureToken(ctx.userId, v.id) : null} />
          </Card>
        </>
      )}
    </div>
  );
}
