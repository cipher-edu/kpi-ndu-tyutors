import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { getVisit, issueCaptureToken, listVisitFiles, VISIT_EDIT_WINDOW_MS, type VisitDetail } from "@/server/visits";
import { Alert, Badge, ButtonLink, Card, formatDateTime, formatNumber, PageHeader } from "@/components/ui";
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
export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("visits.read", `/visits/${id}`);
  if (!UUID_RE.test(id)) notFound();
  const v = await load(getVisit(ctx, id));
  const files = await load(listVisitFiles(ctx, id));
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
          v.canEdit ? (
            <ButtonLink href={`/visits/${v.id}/edit`} variant="secondary" size="sm" iconLeft="edit">
              Tahrirlash / o&apos;chirish
            </ButtonLink>
          ) : undefined
        }
      />
      {own && v.canEdit ? (
        <Alert tone="info">{`Tashrifni ${formatDateTime(editUntil)} gacha tahrirlash yoki o'chirish mumkin.`}</Alert>
      ) : own && v.source === "erp" ? (
        <Alert tone="neutral">Tashrifni faqat 24 soat ichida tahrirlash mumkin</Alert>
      ) : null}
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
                  <Badge tone="warning" size="sm" icon="alert">Shubhali</Badge>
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
    </div>
  );
}
