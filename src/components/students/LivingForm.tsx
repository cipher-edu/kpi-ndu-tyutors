"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, FieldRow, Input, Select, formatNumber } from "@/components/ui";
import { gpsProblem, useGpsFix } from "@/components/visits/VisitGeo";
import { YandexMap } from "@/components/visits/YandexMap";
import type { LivingFormState } from "@/app/(app)/students/[id]/living-actions";

/*
 * D-125: talabaning yashash joyi (ERP). Yashash turi (h_accommodation), viloyat → tuman (h_soato), manzil matni, uy egasi telefoni
 * (PII — bo'sh qoldirilsa o'zgarmaydi) va xarita nuqtasi: FAQAT joyida turib GPS ("Hozirgi joyni manzil sifatida belgilash",
 * aniqlik ≤ 100 m). Qo'lda nuqta yo'q. `gps=false` (talaba kartasi — geolokatsiya ruxsati faqat /visits/*) → GPS sahifasiga havola.
 */
type CodeName = { code: string; name: string };
type Action = (prev: LivingFormState, form: FormData) => Promise<LivingFormState>;

export type LivingFormInitial = {
  accommodationCode: string | null;
  provinceCode: string | null;
  districtCode: string | null;
  hasAddress: boolean;
  hasLandlordPhone: boolean;
  hasGeo: boolean;
  updatedAt: string | null;
};

export function LivingForm({
  action,
  studentId,
  options,
  initial,
  gps: gpsEnabled,
  gpsHref,
  rentCodes = ["14"],
  onSaved,
}: {
  action: Action;
  studentId: string;
  options: { accommodation: CodeName[]; provinces: CodeName[]; districts: CodeName[] };
  initial: LivingFormInitial;
  gps: boolean;
  gpsHref?: string;
  rentCodes?: string[];
  onSaved?: string;
}) {
  const [state, run, pending] = useActionState(action, null);
  const router = useRouter();
  const [acc, setAcc] = useState(initial.accommodationCode ?? "");
  const [prov, setProv] = useState(initial.provinceCode ?? "");
  const [dist, setDist] = useState(initial.districtCode ?? "");
  // Boshqariladigan (controlled): React 19 forma amalidan keyin boshqarilmagan maydonlarni tozalaydi — xato bo'lsa kiritilgan
  // matn yo'qolmasin. Muvaffaqiyatli saqlangach tozalanadi (saqlangan qiymat yashirin ko'rsatiladi).
  const [addr, setAddr] = useState("");
  const [phone, setPhone] = useState("");
  const [useGps, setUseGps] = useState(false);
  const gps = useGpsFix();
  const fix = gps.state.fix;
  const problem = useGps ? gpsProblem(fix) : null;

  useEffect(() => {
    if (!state?.ok) return;
    setUseGps(false);
    setAddr("");
    setPhone("");
    if (onSaved) router.push(onSaved);
    router.refresh();
  }, [state, router, onSaved]);

  const districts = useMemo(() => options.districts.filter((d) => prov && d.code.startsWith(prov)), [options.districts, prov]);
  const f = state && !state.ok ? (state.fields ?? {}) : {};
  const opt = (l: CodeName[]) => l.map((o) => ({ value: o.code, label: o.name }));
  const rent = rentCodes.includes(acc);

  return (
    <form
      action={run}
      className="flex flex-col gap-4"
      data-testid="living-form"
      onSubmit={(e) => {
        if (useGps && problem) e.preventDefault();
      }}
    >
      <input type="hidden" name="studentId" value={studentId} />
      <input type="hidden" name="updatedAt" value={state?.ok && state.updatedAt ? state.updatedAt : (initial.updatedAt ?? "")} />
      {state ? (
        <Alert tone={state.ok ? "success" : "danger"} title={state.ok ? undefined : "Saqlanmadi"}>
          {[state.message, ...Object.values(f)].filter((x, i, a) => x && a.indexOf(x) === i).join(" — ")}
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow id="living-acc" label="Yashash turi" error={f.accommodationCode} hint="Tashrif normasi kategoriyasi shu turdan aniqlanadi (ERP qiymati HEMIS'dan ustun)">
          {(p) => <Select {...p} name="accommodationCode" options={opt(options.accommodation)} placeholder="Tanlang…" value={acc} onChange={setAcc} invalid={!!f.accommodationCode} />}
        </FieldRow>
        <FieldRow id="living-prov" label="Viloyat" optional error={f.provinceCode}>
          {(p) => (
            <Select
              {...p}
              name="provinceCode"
              options={opt(options.provinces)}
              placeholder="Tanlang…"
              value={prov}
              onChange={(v) => {
                setProv(v);
                if (!v || !dist.startsWith(v)) setDist("");
              }}
            />
          )}
        </FieldRow>
        <FieldRow id="living-dist" label="Tuman / shahar" optional error={f.districtCode}>
          {(p) => <Select {...p} name="districtCode" options={opt(districts)} placeholder={prov ? "Tanlang…" : "Avval viloyat"} value={dist} onChange={setDist} disabled={!prov} invalid={!!f.districtCode} />}
        </FieldRow>
        <FieldRow id="living-addr" label="Manzil (ko'cha, uy, xonadon)" optional error={f.address} hint={initial.hasAddress ? "Saqlangan manzil bor — o'zgartirish uchun yangisini kiriting, bo'sh qoldirsangiz o'zgarmaydi." : "Ko'pi bilan 300 belgi."}>
          {(p) => <Input {...p} name="address" value={addr} onChange={(e) => setAddr(e.target.value)} maxLength={300} autoComplete="off" placeholder={initial.hasAddress ? "•••• (saqlangan)" : "Masalan: Navoiy ko'chasi 12-uy, 5-xonadon"} invalid={!!f.address} />}
        </FieldRow>
        <FieldRow id="living-phone" label="Uy egasi telefoni" optional error={f.landlordPhone} hint={rent ? "Ijarada yashaydi — uy egasi raqami tavsiya etiladi. Faqat maxfiy ma'lumotga ruxsati borlar ko'radi." : "Faqat maxfiy ma'lumotga ruxsati borlar ko'radi."}>
          {(p) => <Input {...p} name="landlordPhone" value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="off" placeholder={initial.hasLandlordPhone ? "•••• (saqlangan)" : "+998 90 123 45 67"} invalid={!!f.landlordPhone} />}
        </FieldRow>
        {initial.hasAddress || initial.hasLandlordPhone ? (
          <div className="flex flex-col justify-end gap-1 text-sm text-fg">
            {initial.hasAddress ? (
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" name="clearAddress" /> Saqlangan manzilni o&apos;chirish
              </label>
            ) : null}
            {initial.hasLandlordPhone ? (
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" name="clearPhone" /> Uy egasi telefonini o&apos;chirish
              </label>
            ) : null}
          </div>
        ) : null}
      </div>

      <fieldset className="m-0 flex flex-col gap-2 rounded-lg border border-line p-3" data-testid="living-geo">
        <legend className="px-1 text-sm font-medium text-fg">Xarita nuqtasi</legend>
        <p className="m-0 text-xs text-muted">
          {initial.hasGeo ? "Nuqta belgilangan. " : "Nuqta hali belgilanmagan. "}
          Nuqta faqat talaba yashaydigan joyda turib, qurilma GPS&apos;idan olinadi (aniqlik ≤ 100 m) — qo&apos;lda qo&apos;yilmaydi.
        </p>
        {gpsEnabled ? (
          <>
            {useGps && fix ? (
              <>
                <input type="hidden" name="geoLat" value={String(fix.lat)} />
                <input type="hidden" name="geoLng" value={String(fix.lng)} />
                <input type="hidden" name="geoAccuracyM" value={String(fix.accuracy)} />
                <input type="hidden" name="geoTakenAt" value={new Date(fix.timestamp).toISOString()} />
              </>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                size="sm"
                variant={useGps && fix ? "secondary" : "primary"}
                iconLeft="mapPin"
                loading={gps.state.status === "watching" && !fix}
                onClick={() => {
                  setUseGps(true);
                  gps.start();
                }}
              >
                {useGps && fix ? "Qayta aniqlash" : "Hozirgi joyni manzil sifatida belgilash"}
              </Button>
              {useGps && fix ? (
                <span className="te-num text-sm text-fg" aria-live="polite" data-testid="living-accuracy">
                  Aniqlik ±{formatNumber(Math.round(fix.accuracy))} m{gps.state.status === "watching" ? " · aniqlanmoqda…" : ""}
                </span>
              ) : null}
              {useGps ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => { setUseGps(false); gps.stop(); }}>
                  Bekor qilish
                </Button>
              ) : null}
            </div>
            {useGps && fix ? <YandexMap apiKey={null} label="Joriy joylashuv xaritada" height={220} points={[{ lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracy, label: "Talaba yashash joyi (siz shu yerdasiz)", tone: "student" }]} /> : null}
            {gps.state.message ? <p className="m-0 text-xs text-warning-fg" role="status">{gps.state.message}</p> : null}
            {useGps && fix && problem ? <p className="m-0 text-xs text-danger-fg" role="alert">{problem}</p> : null}
            {f.geo ? <p className="m-0 text-xs text-danger-fg" role="alert">{f.geo}</p> : null}
          </>
        ) : gpsHref ? (
          // To'liq sahifa yuklanishi (Link emas): geolokatsiya ruxsati (Permissions-Policy) faqat /visits/* hujjatida.
          <a href={gpsHref} className="inline-flex w-fit items-center gap-1 text-sm font-medium text-link hover:underline" data-testid="living-gps-link">
            Hozirgi joyni manzil sifatida belgilash (GPS) →
          </a>
        ) : null}
      </fieldset>

      <div>
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={pending || (useGps && (!fix || !!problem))}>
          Saqlash
        </Button>
      </div>
    </form>
  );
}
