"use client";

import { startTransition, useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, ButtonLink, FieldRow, Input, Select, Textarea, formatDate, formatNumber, useToast, type SelectOptionGroup } from "@/components/ui";
import type { VisitFormState } from "@/app/(app)/visits/new/actions";
import { KIND_LABEL } from "./StudentVisits";

/*
 * Tashrif kiritish formasi (D-94 / W1-F2-07). Server Action + `useActionState`: yuborilayotganda tugma bloklanadi,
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

export function VisitForm({
  action,
  students,
  defaultStudentId,
  nowLocal,
  minLocal,
  textMax,
}: {
  action: (prev: VisitFormState, form: FormData) => Promise<VisitFormState>;
  students: VisitFormStudent[];
  defaultStudentId?: string;
  /** Toshkent vaqti "YYYY-MM-DDTHH:mm" (server) — standart qiymat va yuqori chegara. */
  nowLocal: string;
  minLocal: string;
  textMax: number;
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
      router.push("/visits");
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
      <input type="hidden" name="clientRequestId" value={requestId} />
      {g ? (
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

      <FieldRow id="visit-student" label="Talaba" required error={f.studentId} hint={`Sizga biriktirilgan ${formatNumber(students.length)} ta talaba`}>
        {(p) => <Select {...p} name="studentId" options={options} placeholder="Talabani tanlang…" defaultValue={defaultStudentId ?? ""} invalid={!!f.studentId} />}
      </FieldRow>

      <div className="grid gap-5 sm:grid-cols-2">
        <FieldRow id="visit-at" label="Tashrif vaqti" required error={f.visitedAt} hint="Toshkent vaqti; 30 kundan eski bo'lmasin">
          {(p) => <Input {...p} type="datetime-local" name="visitedAt" defaultValue={nowLocal} min={minLocal} invalid={!!f.visitedAt} />}
        </FieldRow>
        <FieldRow id="visit-kind" label="Tashrif turi" required error={f.kind}>
          {(p) => <Select {...p} name="kind" options={KINDS} placeholder="Tanlang…" defaultValue="" invalid={!!f.kind} />}
        </FieldRow>
      </div>

      <FieldRow id="visit-result" label="Natija" optional error={f.result} hint={`Masalan: yashash sharoiti, talaba bilan suhbat xulosasi. Ko'pi bilan ${formatNumber(textMax)} belgi.`}>
        {(p) => <Textarea {...p} name="result" maxLength={textMax} rows={3} invalid={!!f.result} />}
      </FieldRow>
      <FieldRow id="visit-note" label="Izoh" optional error={f.note} hint={`Ko'pi bilan ${formatNumber(textMax)} belgi.`}>
        {(p) => <Textarea {...p} name="note" maxLength={textMax} rows={2} invalid={!!f.note} />}
      </FieldRow>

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

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={pending || students.length === 0}>
          Tashrifni saqlash
        </Button>
        <ButtonLink href="/visits" variant="ghost">
          Bekor qilish
        </ButtonLink>
      </div>
    </form>
  );
}
