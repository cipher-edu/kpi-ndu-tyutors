"use client";

import { startTransition, useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, ButtonLink, FieldRow, Input, Select, Textarea, formatDate, formatNumber, useToast, type SelectOptionGroup } from "@/components/ui";
import type { VisitFormState } from "@/app/(app)/visits/new/actions";
import type { LivingOptions } from "@/server/visits";
import type { VisitLivingCheck } from "@/db/schema/visits";
import { KIND_LABEL } from "./StudentVisits";

/*
 * Tashrif kiritish/tahrirlash formasi (D-94 / W1-F2-07, I-QZ10). Tahrirda talaba va joylashuv o'zgarmaydi (dalil), `version` bilan. Server Action + `useActionState`: yuborilayotganda tugma bloklanadi,
 * `clientRequestId` (forma ochilganda bir marta) — takroriy yuborish bitta yozuv beradi. Joylashuv ixtiyoriy
 * (brauzer geolokatsiyasi, aniqlik ko'rsatiladi). Vaqt — Toshkent; 30 kundan eski / kelajak sanani server rad etadi.
 */

export type VisitFormStudent = { id: string; fullName: string; groupName: string | null; lastVisitAt: string | null };

type Geo = { lat: number; lng: number; accuracyM: number | null };
type GeoState = { status: "idle" | "loading" | "ok" | "error"; geo?: Geo; message?: string };

const KINDS = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }));

function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // Eski brauzer: v4 shakli (kalit faqat takrorni aniqlash uchun).
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.floor(Math.random() * 16) >> (Number(c) / 4))).toString(16));
}

/** Tahrir rejimi: mavjud qiymatlar (server). */
export type VisitFormEdit = {
  id: string;
  version: number;
  studentName: string;
  visitedAtLocal: string;
  kind: string;
  result: string | null;
  note: string | null;
  geoLabel: string | null;
  livingCheck: VisitLivingCheck | null;
};

type LivingMode = "" | "confirmed" | "changed";

/** Yashash joyi tekshiruvi (D-94 `living_check`): HEMIS anketasini tasdiqlash yoki farqni qayd etish (talaba jadvali o'zgarmaydi). */
function LivingFieldset({ options, initial, error, disabled }: { options: LivingOptions; initial: VisitLivingCheck | null; error?: string; disabled: boolean }) {
  const [mode, setMode] = useState<LivingMode>(initial ? (initial.confirmed ? "confirmed" : "changed") : "");
  const ch = initial && !initial.confirmed ? initial.changes : undefined;
  const opt = (list: { code: string; name: string }[]) => list.map((o) => ({ value: o.code, label: o.name }));
  const radios: { v: LivingMode; label: string }[] = [
    { v: "", label: "Tekshirilmadi" },
    { v: "confirmed", label: "HEMIS'dagi ma'lumot to'g'ri" },
    { v: "changed", label: "O'zgargan" },
  ];
  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-lg border border-line p-3" aria-describedby={error ? "visit-living-err" : undefined}>
      <legend className="px-1 text-sm font-medium text-fg">
        Yashash joyi tekshiruvi <span className="text-xs font-normal text-subtle">(ixtiyoriy)</span>
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2" role="radiogroup" aria-label="Yashash joyi tekshiruvi">
        {radios.map((r) => (
          <label key={r.v || "none"} className="inline-flex min-h-6 items-center gap-2 text-sm text-fg">
            <input type="radio" name="living" value={r.v} checked={mode === r.v} onChange={() => setMode(r.v)} disabled={disabled} />
            {r.label}
          </label>
        ))}
      </div>
      {mode === "changed" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow id="visit-living-status" label="Yashash holati (haqiqiy)" optional>
            {(p) => <Select {...p} name="livingStatus" options={opt(options.livingStatus)} placeholder="O'zgarmagan" defaultValue={ch?.livingStatus ?? ""} disabled={disabled} />}
          </FieldRow>
          <FieldRow id="visit-living-acc" label="Turar joy turi (haqiqiy)" optional>
            {(p) => <Select {...p} name="livingAccommodation" options={opt(options.accommodation)} placeholder="O'zgarmagan" defaultValue={ch?.accommodation ?? ""} disabled={disabled} />}
          </FieldRow>
          <FieldRow id="visit-living-roommates" label="Xonadoshlar soni" optional>
            {(p) => <Input {...p} type="number" name="livingRoommates" min={0} max={50} inputMode="numeric" defaultValue={ch?.roommates ?? ""} disabled={disabled} />}
          </FieldRow>
          <FieldRow id="visit-living-note" label="Farq izohi" optional hint="Masalan: manzil o'zgargan, ijara shartnomasi yo'q. Ko'pi bilan 300 belgi.">
            {(p) => <Input {...p} name="livingNote" maxLength={300} defaultValue={ch?.note ?? ""} disabled={disabled} />}
          </FieldRow>
        </div>
      ) : null}
      <p className="m-0 text-xs text-subtle">Talaba ma&apos;lumoti HEMIS&apos;da o&apos;zgartirilmaydi — farq tashrif yozuvida saqlanadi va tekshiruvda ko&apos;rinadi.</p>
      {error ? (
        <p id="visit-living-err" className="m-0 text-xs text-danger-fg" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export function VisitForm({
  action,
  students,
  defaultStudentId,
  nowLocal,
  minLocal,
  textMax,
  living,
  edit,
}: {
  action: (prev: VisitFormState, form: FormData) => Promise<VisitFormState>;
  students: VisitFormStudent[];
  defaultStudentId?: string;
  /** Toshkent vaqti "YYYY-MM-DDTHH:mm" (server) — standart qiymat va yuqori chegara. */
  nowLocal: string;
  minLocal: string;
  textMax: number;
  living: LivingOptions;
  edit?: VisitFormEdit;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [requestId, setRequestId] = useState(newRequestId);
  const [geo, setGeo] = useState<GeoState>({ status: "idle" });
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message);
      router.push(state.id ? `/visits/${state.id}` : "/visits");
      router.refresh();
    } else if (!state.fields) {
      // Server rad etdi (masalan biriktirish o'zgargan) — keyingi urinish yangi so'rov.
      setRequestId(newRequestId());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const options = useMemo<SelectOptionGroup[]>(() => {
    const by = new Map<string, VisitFormStudent[]>();
    for (const s of students) {
      const g = s.groupName ?? "Guruh ko'rsatilmagan";
      by.set(g, [...(by.get(g) ?? []), s]);
    }
    return [...by.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "uz"))
      .map(([label, list]) => ({
        label,
        options: list.map((s) => ({ value: s.id, label: `${s.fullName} — ${s.lastVisitAt ? `oxirgi tashrif ${formatDate(s.lastVisitAt)}` : "hali tashrif yo'q"}` })),
      }));
  }, [students]);

  const locate = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeo({ status: "error", message: "Brauzer joylashuvni aniqlay olmaydi. Tashrifni joylashuvsiz saqlash mumkin." });
      return;
    }
    setGeo({ status: "loading" });
    navigator.geolocation.getCurrentPosition(
      (p) => setGeo({ status: "ok", geo: { lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)), accuracyM: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null } }),
      (e) =>
        setGeo({
          status: "error",
          message: e.code === e.PERMISSION_DENIED ? "Joylashuvga ruxsat berilmadi. Brauzer sozlamasida ruxsat bering yoki joylashuvsiz saqlang." : "Joylashuvni aniqlab bo'lmadi. Qayta urinib ko'ring yoki joylashuvsiz saqlang.",
        }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };

  const f = state && !state.ok ? state.fields ?? {} : {};
  const g = geo.status === "ok" ? geo.geo : undefined;

  return (
    <form
      className="flex max-w-2xl flex-col gap-5"
      onSubmit={(e) => {
        // `action=` o'rniga: React 19 forma action'dan keyin maydonlarni tozalaydi — xato bo'lsa kiritilgan matn yo'qolmasin.
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {edit ? (
        <>
          <input type="hidden" name="id" value={edit.id} />
          <input type="hidden" name="version" value={edit.version} />
        </>
      ) : (
        <input type="hidden" name="clientRequestId" value={requestId} />
      )}
      {g && !edit ? (
        <>
          <input type="hidden" name="geoLat" value={g.lat} />
          <input type="hidden" name="geoLng" value={g.lng} />
          <input type="hidden" name="geoAccuracyM" value={g.accuracyM ?? ""} />
        </>
      ) : null}

      {state && !state.ok ? (
        <Alert tone="danger" title="Tashrif saqlanmadi">
          {state.message}
        </Alert>
      ) : null}

      {edit ? (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-fg">Talaba</span>
          <span className="text-sm text-fg">{edit.studentName}</span>
          <span className="text-xs text-subtle">Talabani tahrirda o&apos;zgartirib bo&apos;lmaydi — noto&apos;g&apos;ri bo&apos;lsa, tashrifni o&apos;chirib, qaytadan kiriting.</span>
        </div>
      ) : (
        <FieldRow id="visit-student" label="Talaba" required error={f.studentId} hint={`Sizga biriktirilgan ${formatNumber(students.length)} ta talaba`}>
          {(p) => <Select {...p} name="studentId" options={options} placeholder="Talabani tanlang…" defaultValue={defaultStudentId ?? ""} invalid={!!f.studentId} />}
        </FieldRow>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <FieldRow id="visit-at" label="Tashrif vaqti" required error={f.visitedAt} hint="Toshkent vaqti; 30 kundan eski bo'lmasin">
          {(p) => <Input {...p} type="datetime-local" name="visitedAt" defaultValue={edit?.visitedAtLocal ?? nowLocal} min={minLocal} max={nowLocal} invalid={!!f.visitedAt} />}
        </FieldRow>
        <FieldRow id="visit-kind" label="Tashrif turi" required error={f.kind}>
          {(p) => <Select {...p} name="kind" options={KINDS} placeholder="Tanlang…" defaultValue={edit?.kind ?? ""} invalid={!!f.kind} />}
        </FieldRow>
      </div>

      <FieldRow id="visit-result" label="Natija" optional error={f.result} hint={`Masalan: yashash sharoiti, talaba bilan suhbat xulosasi. Ko'pi bilan ${formatNumber(textMax)} belgi.`}>
        {(p) => <Textarea {...p} name="result" maxLength={textMax} rows={3} defaultValue={edit?.result ?? ""} invalid={!!f.result} />}
      </FieldRow>
      <FieldRow id="visit-note" label="Izoh" optional error={f.note} hint={`Ko'pi bilan ${formatNumber(textMax)} belgi.`}>
        {(p) => <Textarea {...p} name="note" maxLength={textMax} rows={2} defaultValue={edit?.note ?? ""} invalid={!!f.note} />}
      </FieldRow>

      <LivingFieldset options={living} initial={edit?.livingCheck ?? null} error={f.livingCheck} disabled={pending} />

      {edit ? (
        <div className="flex flex-col gap-1 rounded-lg border border-line p-3">
          <span className="text-sm font-medium text-fg">Joylashuv</span>
          <span className="te-num text-sm text-fg">{edit.geoLabel ?? "Joylashuvsiz saqlangan"}</span>
          <span className="text-xs text-subtle">Joylashuv tashrif paytida qayd etiladi va tahrirlanmaydi.</span>
        </div>
      ) : (
      <fieldset className="m-0 flex flex-col gap-2 rounded-lg border border-line p-3">
        <legend className="px-1 text-sm font-medium text-fg">
          Joylashuv <span className="text-xs font-normal text-subtle">(ixtiyoriy)</span>
        </legend>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" variant="secondary" iconLeft="mapPin" onClick={locate} loading={geo.status === "loading"} disabled={pending}>
            {g ? "Joylashuvni yangilash" : "Joylashuvni aniqlash"}
          </Button>
          {g ? (
            <>
              <span className="te-num text-sm text-fg" aria-live="polite">
                {`${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}`}
                {g.accuracyM != null ? <span className="text-muted">{` · aniqlik ±${formatNumber(g.accuracyM)} m`}</span> : null}
              </span>
              <Button type="button" size="xs" variant="ghost" onClick={() => setGeo({ status: "idle" })} disabled={pending}>
                Olib tashlash
              </Button>
            </>
          ) : (
            <span className="text-xs text-subtle">Tashrif joyida bo&apos;lsangiz, joylashuvni qo&apos;shing — bu tasdiq sifatida saqlanadi.</span>
          )}
        </div>
        {g && g.accuracyM != null && g.accuracyM > 1000 ? <p className="m-0 text-xs text-warning-fg">Aniqlik past (1 km dan katta). Ochiq joyda qayta aniqlab ko&apos;ring.</p> : null}
        {geo.status === "error" ? <p className="m-0 text-xs text-danger-fg" role="alert">{geo.message}</p> : null}
      </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={pending || (!edit && students.length === 0)}>
          {edit ? "O'zgarishlarni saqlash" : "Tashrifni saqlash"}
        </Button>
        <ButtonLink href={edit ? `/visits/${edit.id}` : "/visits"} variant="ghost">
          Bekor qilish
        </ButtonLink>
      </div>
    </form>
  );
}
