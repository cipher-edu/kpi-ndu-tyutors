import { Badge, formatDateTime, formatNumber } from "@/components/ui";
import type { Actor } from "@/server/http/service";
import { getLivingView, livingFormOptions } from "@/server/living";
import { getRiskModel } from "@/server/risk";
import { adoptVisitGeoAction, revealLivingAction, saveLivingAction } from "@/app/(app)/students/[id]/living-actions";
import { LivingForm } from "./LivingForm";
import { AdoptVisitGeo, LivingReveal } from "./LivingClient";

/*
 * D-125: talaba kartasidagi "Yashash joyi" bloki. ERP qiymati (tyutor to'ldiradi) HEMIS'dan ustun; manba, kim/qachon va tarix.
 * PII (manzil, uy egasi telefoni, koordinata) faqat `students.read_sensitive` — "ko'rsatish" tugmasi bilan (audit).
 */
const SOURCE: Record<string, string> = { card: "talaba kartasi", visit_form: "tashrif formasi", visit_adopt: "tashrif nuqtasi (admin)" };
const GEO_SOURCE: Record<string, string> = { device_gps: "joyida GPS", visit_gps: "tashrif GPS'i" };
const FIELD: Record<string, string> = { accommodationCode: "yashash turi", provinceCode: "viloyat", districtCode: "tuman", address: "manzil", landlordPhone: "uy egasi telefoni", geo: "xarita nuqtasi" };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-2xs uppercase tracking-wide text-subtle">{label}</dt>
      <dd className="text-sm text-fg">{children}</dd>
    </div>
  );
}

export async function LivingBlock({ actor, studentId }: { actor: Actor; studentId: string }) {
  const [v, opts, model] = await Promise.all([getLivingView(actor, studentId), livingFormOptions(), getRiskModel()]);
  const nm = (list: { code: string; name: string }[], c: string | null) => (c ? (list.find((o) => o.code === c)?.name ?? c) : null);
  const e = v.erp;
  const accName = nm(opts.accommodation, v.effective.accommodationCode);
  const place = [nm(opts.provinces, e?.provinceCode ?? v.hemis.provinceCode), nm(opts.districts, e?.districtCode ?? v.hemis.districtCode)].filter(Boolean).join(", ");
  const placeFrom = e?.provinceCode ? "ERP" : v.hemis.provinceCode ? "HEMIS" : null;

  return (
    <section className="rounded-card border border-line bg-surface p-5" aria-labelledby="sec-living" id="yashash" data-testid="living-block">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 id="sec-living" className="text-base font-semibold text-fg">Yashash joyi</h2>
        <Badge tone={v.complete ? "success" : "warning"} size="sm" dot>
          {v.complete ? "To'ldirilgan" : "To'ldirilmagan"}
        </Badge>
        {e ? <span className="text-xs text-muted">{`ERP · ${SOURCE[e.source] ?? e.source} · ${e.updatedBy ?? "—"} · ${formatDateTime(e.updatedAt)}`}</span> : <span className="text-xs text-muted">ERP&apos;da hali kiritilmagan — HEMIS qiymati ko&apos;rsatilmoqda</span>}
      </div>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Yashash turi">
          {accName ?? <span className="text-subtle">—</span>}
          {v.effective.accommodationFrom ? <span className="ml-1 text-xs text-muted">({v.effective.accommodationFrom === "erp" ? "ERP" : "HEMIS"})</span> : null}
        </Field>
        <Field label="Viloyat / tuman">
          {place || <span className="text-subtle">—</span>}
          {placeFrom ? <span className="ml-1 text-xs text-muted">({placeFrom})</span> : null}
        </Field>
        <Field label="Manzil · uy egasi tel.">
          {e ? `${e.hasAddress ? "manzil kiritilgan" : "manzil yo'q"} · ${e.hasLandlordPhone ? "telefon bor" : "telefon yo'q"}` : <span className="text-subtle">—</span>}
        </Field>
        <Field label="Xarita nuqtasi">
          {e?.geo ? (
            <span>
              {`±${formatNumber(e.geo.accuracyM ?? 0)} m · ${GEO_SOURCE[e.geo.source ?? ""] ?? "GPS"}`}
              {e.geo.takenAt ? <span className="block text-xs text-muted">{formatDateTime(e.geo.takenAt)}</span> : null}
            </span>
          ) : v.hemis.hasGeo ? (
            "HEMIS koordinatasi"
          ) : (
            <span className="text-warning-fg">belgilanmagan</span>
          )}
        </Field>
      </dl>

      {v.canSeeSensitive && e && (e.hasAddress || e.hasLandlordPhone || e.geo) ? (
        <div className="mt-4 border-t border-line-subtle pt-4">
          <LivingReveal studentId={studentId} reveal={revealLivingAction} />
        </div>
      ) : null}

      {v.adoptCandidate ? (
        <div className="mt-4 border-t border-line-subtle pt-4">
          <AdoptVisitGeo
            visitId={v.adoptCandidate.visitId}
            action={adoptVisitGeoAction}
            label={`Talabada koordinata yo'q. Qabul qilingan tashrif: ${formatDateTime(v.adoptCandidate.visitedAt)}${v.adoptCandidate.tutorName ? ` · ${v.adoptCandidate.tutorName}` : ""}${v.adoptCandidate.accuracyM != null ? ` · GPS ±${formatNumber(v.adoptCandidate.accuracyM)} m` : ""}.`}
          />
        </div>
      ) : null}

      {v.canEdit ? (
        <details className="mt-4 border-t border-line-subtle pt-4" open={!v.complete}>
          <summary className="cursor-pointer text-sm font-medium text-primary">{e ? "Yashash joyini tahrirlash" : "Yashash joyini to'ldirish"}</summary>
          <div className="mt-3">
            <LivingForm
              action={saveLivingAction}
              studentId={studentId}
              options={opts}
              rentCodes={model.rentCodes}
              gps={false}
              gpsHref={`/visits/living/${studentId}`}
              initial={{
                accommodationCode: e?.accommodationCode ?? v.hemis.accommodationCode,
                provinceCode: e?.provinceCode ?? v.hemis.provinceCode,
                districtCode: e?.districtCode ?? v.hemis.districtCode,
                hasAddress: !!e?.hasAddress,
                hasLandlordPhone: !!e?.hasLandlordPhone,
                hasGeo: !!e?.geo,
                updatedAt: e?.updatedAt ?? null,
              }}
            />
          </div>
        </details>
      ) : null}

      {v.history.length ? (
        <details className="mt-4 border-t border-line-subtle pt-4">
          <summary className="cursor-pointer text-sm text-muted">O&apos;zgarishlar tarixi ({v.history.length})</summary>
          <ol className="mt-2 flex flex-col divide-y divide-line-subtle text-sm" data-testid="living-history">
            {v.history.map((h) => (
              <li key={h.at} className="flex flex-wrap gap-x-3 gap-y-1 py-2">
                <span className="te-num text-muted">{formatDateTime(h.at)}</span>
                <span className="text-fg">{h.by ?? "—"}</span>
                <span className="text-muted">{SOURCE[h.source] ?? h.source}</span>
                <span className="text-fg">{Object.keys(h.changes).filter((k) => FIELD[k]).map((k) => FIELD[k]).join(", ") || "—"}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
