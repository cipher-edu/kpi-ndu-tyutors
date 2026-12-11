"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, ButtonLink, FieldRow, Input, Select, Textarea, formatDate, formatNumber, useToast, type SelectOptionGroup } from "@/components/ui";
import type { VisitFormState } from "@/app/(app)/visits/new/actions";
import type { LivingOptions } from "@/server/visits";
import type { VisitLivingCheck } from "@/db/schema/visits";
import { KIND_LABEL } from "./StudentVisits";
import { gpsProblem, useGpsFix, VisitGeoField } from "./VisitGeo";
import { VisitFormFiles, type PendingFile } from "./VisitFormFiles";
import { ensureMapsDocument } from "./YandexMap";
import { appendCapture, type CaptureGps } from "./photo.client";
import { HouseholdField } from "./HouseholdField";
import { enqueueVisit } from "./offline/queue.client";
import { LivingFirstVisit } from "@/components/students/LivingFirstVisit";

/** D-119: server `capturedAt` ni tashrif yaratilishidan 15 daqiqa oldingacha qabul qiladi — klient zaxira bilan 14 daqiqa. */
const PHOTO_MAX_AGE_MS = 14 * 60_000;

/*
 * Tashrif kiritish/tahrirlash formasi (D-94 / W1-F2-07, I-QZ10). Tahrirda talaba va joylashuv o'zgarmaydi (dalil), `version` bilan. Server Action + `useActionState`: yuborilayotganda tugma bloklanadi,
 * `clientRequestId` (forma ochilganda bir marta) — takroriy yuborish bitta yozuv beradi. Vaqt — Toshkent; 30 kundan eski /
 * kelajak sanani server rad etadi.
 * D-118: joylashuv MAJBURIY (onlayn turidan tashqari) va faqat GPS'dan (`VisitGeo`, Yandex xarita — faqat ko'rsatish);
 * suratlar/akt shu formaning o'zida: avval tashrif yaratiladi, keyin fayllar birma-bir yuklanadi; xato bo'lgan fayl
 * nomi bilan ko'rsatiladi va qayta yuklanadi (tashrif qayta yaratilmaydi — `createdId` / `clientRequestId`).
 * D-119: suratlar faqat jonli kameradan; har biri `capturedAt` + oxirgi GPS fix + server bergan bir martalik `captureToken` bilan.
 */

export type VisitFormStudent = { id: string; fullName: string; groupName: string | null; lastVisitAt: string | null };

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
export function LivingFieldset({ options, initial, error, disabled, prefix = "", legend = "Yashash joyi tekshiruvi" }: { options: LivingOptions; initial: VisitLivingCheck | null; error?: string; disabled: boolean; prefix?: string; legend?: string }) {
  const [mode, setMode] = useState<LivingMode>(initial ? (initial.confirmed ? "confirmed" : "changed") : "");
  const ch = initial && !initial.confirmed ? initial.changes : undefined;
  const opt = (list: { code: string; name: string }[]) => list.map((o) => ({ value: o.code, label: o.name }));
  const radios: { v: LivingMode; label: string }[] = [
    { v: "", label: "Tekshirilmadi" },
    { v: "confirmed", label: "HEMIS'dagi ma'lumot to'g'ri" },
    { v: "changed", label: "O'zgargan" },
  ];
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3" aria-describedby={error ? `${prefix}visit-living-err` : undefined}>
      <legend className="px-1 text-sm font-medium text-fg">
        {legend} <span className="text-xs font-normal text-subtle">(ixtiyoriy)</span>
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2" role="radiogroup" aria-label={legend}>
        {radios.map((r) => (
          <label key={r.v || "none"} className="inline-flex min-h-6 items-center gap-2 text-sm text-fg">
            <input type="radio" name={`${prefix}living`} value={r.v} checked={mode === r.v} onChange={() => setMode(r.v)} disabled={disabled} />
            {r.label}
          </label>
        ))}
      </div>
      {mode === "changed" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow id={`${prefix}visit-living-status`} label="Yashash holati (haqiqiy)" optional>
            {(p) => <Select {...p} name={`${prefix}livingStatus`} options={opt(options.livingStatus)} placeholder="O'zgarmagan" defaultValue={ch?.livingStatus ?? ""} disabled={disabled} />}
          </FieldRow>
          <FieldRow id={`${prefix}visit-living-acc`} label="Turar joy turi (haqiqiy)" optional>
            {(p) => <Select {...p} name={`${prefix}livingAccommodation`} options={opt(options.accommodation)} placeholder="O'zgarmagan" defaultValue={ch?.accommodation ?? ""} disabled={disabled} />}
          </FieldRow>
          <FieldRow id={`${prefix}visit-living-roommates`} label="Xonadoshlar soni" optional>
            {(p) => <Input {...p} type="number" name={`${prefix}livingRoommates`} min={0} max={50} inputMode="numeric" defaultValue={ch?.roommates ?? ""} disabled={disabled} />}
          </FieldRow>
          <FieldRow id={`${prefix}visit-living-note`} label="Farq izohi" optional hint="Masalan: manzil o'zgargan, ijara shartnomasi yo'q. Ko'pi bilan 300 belgi.">
            {(p) => <Input {...p} name={`${prefix}livingNote`} maxLength={300} defaultValue={ch?.note ?? ""} disabled={disabled} />}
          </FieldRow>
        </div>
      ) : null}
      <p className="m-0 text-xs text-subtle">Talaba ma&apos;lumoti HEMIS&apos;da o&apos;zgartirilmaydi — farq tashrif yozuvida saqlanadi va tekshiruvda ko&apos;rinadi.</p>
      {error ? (
        <p id={`${prefix}visit-living-err`} className="m-0 text-xs text-danger-fg" role="alert">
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
  mapsKey = null,
  nonce,
  photoRequired = false,
  maxBytes = 10 * 1024 * 1024,
  captureToken = null,
  householdSuggestions = {},
  householdMax = 10,
  userId,
  spareCaptureTokens = [],
  defaultHousehold,
  livingGeoMissing = [],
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
  /** D-118: Yandex Maps JS kaliti (yo'q → "kalit sozlanmagan" holati). */
  mapsKey?: string | null;
  nonce?: string;
  /** D-118 `app_settings.visits.photo_required`. */
  photoRequired?: boolean;
  maxBytes?: number;
  /** D-119: sahifa yuklanishida server bergan bir martalik capture token (HMAC, foydalanuvchi + "new"). */
  captureToken?: string | null;
  /** D-120: asosiy talaba → shu xonadondagi (bir xil manzil/yaqin koordinata) deb taxmin qilingan talabalar. */
  householdSuggestions?: Record<string, string[]>;
  householdMax?: number;
  /** D-126: internetsiz navbat egasi (boshqa akkaunt bilan yuborilmaydi). Yo'q → internetsiz saqlash o'chiq. */
  userId?: string;
  /** D-126: internetsiz bir nechta tashrif uchun zaxira capture token'lar (har tashrifga alohida — nonce qayta ishlatilmaydi). */
  spareCaptureTokens?: string[];
  /** D-126: marshrutdan oldindan tanlangan xonadon talabalari. */
  defaultHousehold?: string[];
  /** D-125: yashash nuqtasi (ERP) hali yo'q talabalar — birinchi tashrifda nuqtani manzil sifatida saqlash taklifi. */
  livingGeoMissing?: string[];
}) {
  const [state, setState] = useState<VisitFormState>(null);
  const [pending, setPending] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);
  const [kind, setKind] = useState(edit?.kind ?? "");
  const [primary, setPrimary] = useState(defaultStudentId ?? "");
  const [files, setFiles] = useState<PendingFile[]>([]);
  /** Tashrif yaratildi, lekin ba'zi fayllar yuklanmadi. */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [clientErr, setClientErr] = useState<{ geo?: string; files?: string }>({});
  // D-126: capture token'lar (sahifa yuklanganda) — internetsiz saqlangan har tashrif keyingisini oladi.
  const [tokenIdx, setTokenIdx] = useState(0);
  const tokens = useMemo(() => [captureToken, ...spareCaptureTokens].filter((x): x is string => !!x), [captureToken, spareCaptureTokens]);
  const curToken = tokens[tokenIdx] ?? null;
  const [netOnline, setNetOnline] = useState(true);
  const [formKey, setFormKey] = useState(0);
  const lastUpload = useRef<{ failed: string[]; network: boolean }>({
    failed: [],
    network: false,
  });
  useEffect(() => {
    const on = () => setNetOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  const gps = useGpsFix();
  // Suratga olish momentidagi oxirgi fix (render'dan tashqarida o'qiladi).
  const fixRef = useRef<CaptureGps | null>(null);
  useEffect(() => {
    const f = gps.state.fix;
    fixRef.current = f ? { lat: f.lat, lng: f.lng, accuracy: f.accuracy } : null;
  }, [gps.state.fix]);
  const getFix = useCallback(() => fixRef.current, []);
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    // Client navigatsiya bilan kelinganda hujjat CSP'sida Yandex yo'q — kiritishdan oldin bir marta qayta yuklash.
    if (!edit && mapsKey) ensureMapsDocument();
  }, [edit, mapsKey]);

  /** Fayllarni birma-bir yuklaydi; hammasi yuklansa true. */
  async function uploadAll(visitId: string, list: PendingFile[]): Promise<boolean> {
    let ok = true;
    const failedKeys: string[] = [];
    let network = false;
    for (const f of list) {
      if (f.status === "done") continue;
      setFiles((cur) => cur.map((x) => (x.key === f.key ? { ...x, status: "uploading", error: undefined } : x)));
      let err: string | null = null;
      try {
        const fd = new FormData();
        fd.set("kind", f.kind);
        fd.set("file", f.blob, f.name);
        if (f.capture) appendCapture(fd, f.capture, curToken);
        const res = await fetch(`/api/v1/visits/${visitId}/files`, {
          method: "POST",
          body: fd,
          headers: { "x-requested-with": "fetch" },
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          err = res.status === 413 ? "Fayl juda katta" : (body?.error?.message ?? `Yuklab bo'lmadi (HTTP ${res.status})`);
        }
      } catch {
        err = "Internet aloqasi yo'q";
        network = true;
      }
      if (err) {
        ok = false;
        failedKeys.push(f.key);
      }
      setFiles((cur) => cur.map((x) => (x.key === f.key ? { ...x, status: err ? "error" : "done", error: err ?? undefined } : x)));
    }
    lastUpload.current = { failed: failedKeys, network };
    return ok;
  }

  /**
   * D-126: internetsiz saqlash — forma maydonlari, suratlar (blob + capturedAt + GPS) va capture token IndexedDB navbatiga.
   * `visitId` — tashrif allaqachon yaratilgan, faqat fayllar qolgan. Keyin forma yangi tashrif uchun tozalanadi.
   */
  async function saveOffline(data: FormData, visitId: string | null, onlyKeys?: string[]): Promise<boolean> {
    if (!userId) return false;
    const list = files.filter((x) => x.status !== "done" && (!onlyKeys || onlyKeys.includes(x.key)));
    if (!visitId && list.some((x) => x.kind === "photo") && !curToken) {
      setState({
        ok: false,
        message: "Surat sessiyasi tugadi — sahifani internet bilan yangilang (internetsiz saqlash uchun oldindan olingan token kerak).",
        at: Date.now(),
      });
      return false;
    }
    const sid = String(data.get("studentId") ?? "");
    const name = students.find((s) => s.id === sid)?.fullName ?? "Talaba";
    const extra = data.getAll("household").length;
    try {
      await enqueueVisit({
        id: requestId,
        userId,
        label: extra ? `${name} va yana ${extra} talaba` : name,
        form: data,
        files: list.map((x) => ({
          key: x.key,
          kind: x.kind,
          name: x.name,
          blob: x.blob,
          capture: x.capture,
        })),
        captureToken: curToken,
        visitId,
      });
    } catch {
      setState({
        ok: false,
        message: "Qurilmada saqlab bo'lmadi (brauzer xotirasi yopiq yoki to'la). Internet bilan qayta urinib ko'ring.",
        at: Date.now(),
      });
      return false;
    }
    toast.success(visitId ? "Fayllar navbatga qo'yildi — internet qaytganda yuboriladi" : "Internet yo'q — tashrif qurilmada saqlandi. Internet qaytganda avtomatik yuboriladi.");
    setFiles([]);
    setCreatedId(null);
    setState(null);
    setClientErr({});
    setRequestId(newRequestId());
    setTokenIdx((i) => i + 1);
    setKind("");
    setPrimary("");
    setFormKey((k) => k + 1);
    return true;
  }

  function finish(id: string, message: string) {
    toast.success(message);
    router.push(`/visits/${id}`);
    router.refresh();
  }

  async function submit(data: FormData) {
    setPending(true);
    try {
      if (edit) {
        const r = await action(null, data);
        setState(r);
        if (r?.ok) {
          toast.success(r.message);
          router.push(r.id ? `/visits/${r.id}` : `/visits/${edit.id}`);
          router.refresh();
        }
        return;
      }
      let id = createdId;
      if (!id && userId && typeof navigator !== "undefined" && navigator.onLine === false) {
        await saveOffline(data, null);
        return;
      }
      if (!id) {
        let r: VisitFormState;
        try {
          r = await action(null, data);
        } catch (e) {
          // Tarmoq xatosi — internetsiz navbatga (clientRequestId bir xil: server yozgan bo'lsa ham takror yaratilmaydi).
          if (userId && (await saveOffline(data, null))) return;
          throw e;
        }
        setState(r);
        if (!r?.ok || !r.id) {
          // Server rad etdi (masalan biriktirish o'zgargan) — keyingi urinish yangi so'rov.
          if (r && !r.ok && !r.fields) setRequestId(newRequestId());
          return;
        }
        id = r.id;
        setCreatedId(id);
      }
      const all = await uploadAll(id, files);
      if (all) finish(id, files.length ? "Tashrif va fayllar saqlandi" : "Tashrif saqlandi");
      else if (lastUpload.current.network && userId) {
        const visitId = id;
        if (await saveOffline(new FormData(), visitId, lastUpload.current.failed)) router.push(`/visits/${visitId}`);
      }
    } catch {
      setState({ ok: false, message: "Internet aloqasi yo'q yoki server javob bermadi. Qayta urinib ko'ring — tashrif ikki marta yaratilmaydi.", at: Date.now() });
    } finally {
      setPending(false);
    }
  }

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

  const f = state && !state.ok ? state.fields ?? {} : {};
  const online = kind === "online";
  const locked = pending || !!createdId;
  const failed = files.filter((x) => x.status === "error");

  return (
    <form
      key={formKey}
      className="flex max-w-2xl flex-col gap-5"
      onSubmit={(e) => {
        // `action=` o'rniga: React 19 forma action'dan keyin maydonlarni tozalaydi — xato bo'lsa kiritilgan matn yo'qolmasin.
        e.preventDefault();
        if (pending) return;
        if (!edit && !createdId) {
          const errs: { geo?: string; files?: string } = {};
          if (!online) {
            const p = gpsProblem(gps.state.fix);
            if (p) {
              errs.geo = p;
              if (gps.state.fix && Date.now() - gps.state.fix.timestamp > 170_000) gps.start();
            }
          }
          const photos = files.filter((x) => x.kind === "photo");
          if (photoRequired && !photos.length) errs.files = "Kamida 1 ta surat oling (jonli kamera).";
          else if (photos.some((x) => x.capture && Date.now() - x.capture.capturedAt > PHOTO_MAX_AGE_MS)) errs.files = "Ba'zi suratlar 15 daqiqadan oldin olingan — ularni olib tashlab, qayta oling.";
          setClientErr(errs);
          if (errs.geo || errs.files) return;
        }
        void submit(new FormData(e.currentTarget));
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
      {!edit && !netOnline ? (
        <Alert tone="warning" title="Internet yo'q">
          <span data-testid="visit-offline-banner">
            {userId
              ? "Tashrif qurilmada saqlanadi va internet qaytganda avtomatik yuboriladi (72 soat ichida). Bunday tashrif avtomatik qabul qilinmaydi — tekshiruvchi ko'rib chiqadi."
              : "Saqlash uchun internet kerak."}
          </span>
        </Alert>
      ) : null}
      {state && !state.ok ? (
        <Alert tone="danger" title="Tashrif saqlanmadi">
          {state.message}
        </Alert>
      ) : null}
      {createdId ? (
        <Alert tone={failed.length ? "warning" : "info"} title={failed.length ? "Tashrif saqlandi, lekin ba'zi fayllar yuklanmadi" : "Tashrif saqlandi — fayllar yuklanmoqda"}>
          {failed.length ? (
            <span className="flex flex-col gap-2">
              <span>
                {failed.map((x) => `${x.name}: ${x.error ?? "xato"}`).join("; ")}
              </span>
              <span className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="primary" iconLeft="refresh" loading={pending} disabled={pending} onClick={() => void submit(new FormData())}>
                  Qayta yuklash
                </Button>
                <ButtonLink href={`/visits/${createdId}`} size="sm" variant="ghost">
                  Tashrifni ochish (fayllarni keyin qo&apos;shish)
                </ButtonLink>
              </span>
            </span>
          ) : null}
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
          {(p) => <Select {...p} name="studentId" options={options} placeholder="Talabani tanlang…" defaultValue={defaultStudentId ?? ""} onChange={setPrimary} invalid={!!f.studentId} />}
        </FieldRow>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <FieldRow id="visit-at" label="Tashrif vaqti" required error={f.visitedAt} hint="Toshkent vaqti; 30 kundan eski bo'lmasin">
          {(p) => <Input {...p} type="datetime-local" name="visitedAt" defaultValue={edit?.visitedAtLocal ?? nowLocal} min={minLocal} max={nowLocal} invalid={!!f.visitedAt} />}
        </FieldRow>
        <FieldRow id="visit-kind" label="Tashrif turi" required error={f.kind}>
          {(p) => <Select {...p} name="kind" options={KINDS} placeholder="Tanlang…" value={kind} onChange={setKind} invalid={!!f.kind} disabled={locked} />}
        </FieldRow>
      </div>

      <FieldRow id="visit-result" label="Natija" optional error={f.result} hint={`Masalan: yashash sharoiti, talaba bilan suhbat xulosasi. Ko'pi bilan ${formatNumber(textMax)} belgi.`}>
        {(p) => <Textarea {...p} name="result" maxLength={textMax} rows={3} defaultValue={edit?.result ?? ""} invalid={!!f.result} />}
      </FieldRow>
      <FieldRow id="visit-note" label="Izoh" optional error={f.note} hint={`Ko'pi bilan ${formatNumber(textMax)} belgi.`}>
        {(p) => <Textarea {...p} name="note" maxLength={textMax} rows={2} defaultValue={edit?.note ?? ""} invalid={!!f.note} />}
      </FieldRow>

      <LivingFieldset options={living} initial={edit?.livingCheck ?? null} error={f.livingCheck} disabled={pending} />

      {!edit && !online && primary && livingGeoMissing.includes(primary) ? <LivingFirstVisit accommodation={living.accommodation} disabled={locked} /> : null}

      {edit ? null : (
        <HouseholdField
          students={students}
          primaryId={primary}
          suggestions={householdSuggestions}
          living={living}
          max={householdMax}
          disabled={locked}
          error={f.household}
          initial={defaultHousehold}
        />
      )}

      {edit ? (
        <div className="flex flex-col gap-1 rounded-lg border border-line p-3">
          <span className="text-sm font-medium text-fg">Joylashuv</span>
          <span className="te-num text-sm text-fg">{edit.geoLabel ?? "Joylashuvsiz saqlangan"}</span>
          <span className="text-xs text-subtle">Joylashuv tashrif paytida qayd etiladi va tahrirlanmaydi.</span>
        </div>
      ) : (
        <>
          <VisitGeoField gps={gps} online={online} mapsKey={mapsKey} nonce={nonce} error={clientErr.geo ?? f.geo} disabled={locked} />
          <VisitFormFiles files={files} setFiles={setFiles} photoRequired={photoRequired} maxBytes={maxBytes} disabled={locked} error={clientErr.files} getFix={getFix} />
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={locked || (!edit && students.length === 0)}>
          {edit ? "O'zgarishlarni saqlash" : !netOnline && userId ? "Qurilmaga saqlash (internetsiz)" : "Tashrifni saqlash"}
        </Button>
        <ButtonLink href={edit ? `/visits/${edit.id}` : "/visits"} variant="ghost">
          Bekor qilish
        </ButtonLink>
      </div>
    </form>
  );
}
