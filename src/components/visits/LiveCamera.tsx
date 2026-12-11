"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Badge, Button } from "@/components/ui";
import { frameReady, grabFrame, PHOTO_SOURCE_LIVE, type CaptureGps, type CaptureMeta } from "./photo.client";

/*
 * D-119: ilova ichidagi jonli kamera (panel). Avval brauzer ruxsat holati (`navigator.permissions.query({name:"camera"})`:
 * prompt/granted/denied) ko'rsatiladi; "Kamerani yoqish" tugmasi BOSILGANDA (user gesture ichida, birinchi `await` dan oldin)
 * `getUserMedia({video:{facingMode:{ideal}, width:{ideal:1920}}, audio:false})` chaqiriladi — brauzer ruxsat oynasini ko'rsatadi.
 * `facingMode` faqat `ideal` (majburiy emas): kompyuterda (macOS FaceTime) ham ishlaydi; cheklov tufayli topilmasa —
 * istalgan videoinput (`{video:true}`). "Suratga olish" → joriy kadr canvas'dan JPEG (0.85, ≤ 2048 px), sharti: kamera
 * ochilganiga ≥ 300 ms va kadr real (`videoWidth > 0`). Yopilganda/almashtirilganda/unmount'da barcha track'lar `stop()`.
 * getUserMedia faqat xavfsiz kontekstda: HTTPS yoki localhost/127.0.0.1 (dev). Oddiy HTTP (LAN IP) — kamera yo'q.
 * Sahifa sarlavhasi `Permissions-Policy: camera=(self)` (faqat /visits*) — `camera=()` bo'lsa ruxsat oynasi umuman chiqmaydi.
 */

type Facing = "environment" | "user";
export type CamError = "denied" | "system" | "nodevice" | "busy" | "insecure" | "unsupported" | "policy" | "other";
type PermState = "prompt" | "granted" | "denied" | "unknown";

/** getUserMedia xatosi → tur. macOS tizim darajasidagi rad (Chrome'ga kamera berilmagan) — xabarda "system" bo'ladi. */
export function classifyCameraError(e: unknown, perm: PermState = "unknown"): CamError {
  const n = (e as { name?: string })?.name;
  const m = String((e as { message?: string })?.message ?? "").toLowerCase();
  if (n === "NotAllowedError" || n === "PermissionDeniedError" || n === "SecurityError") {
    if (m.includes("permissions policy") || m.includes("feature policy")) return "policy";
    if (m.includes("system")) return "system";
    // Sayt ruxsati berilgan, lekin baribir rad — odatda OS darajasi (macOS Maxfiylik → Kamera).
    if (perm === "granted") return "system";
    return "denied";
  }
  if (n === "NotFoundError" || n === "DevicesNotFoundError" || n === "OverconstrainedError") return "nodevice";
  if (n === "NotReadableError" || n === "TrackStartError" || n === "AbortError") return "busy";
  return "other";
}

const SYSTEM_HINT = "macOS: Tizim sozlamalari → Maxfiylik va xavfsizlik → Kamera → Google Chrome'ni yoqing, keyin brauzerni to'liq yopib qayta oching. Windows: Sozlamalar → Maxfiylik → Kamera → brauzerga ruxsat bering.";

export const CAMERA_ERROR_TEXT: Record<CamError, string> = {
  denied: "Brauzer bu sayt uchun kameraga ruxsat bermadi. Manzil satridagi kamera (yoki qulf) belgisini bosing → «Kamera» → «Ruxsat berish», so'ng «Qayta urinish».",
  system: `Kamera operatsion tizim darajasida yopiq. ${SYSTEM_HINT}`,
  nodevice: "Qurilmada kamera topilmadi (yoki ulanmagan). Kamerali telefon/noutbukdan foydalaning.",
  busy: `Kamerani ishga tushirib bo'lmadi: u boshqa ilovada (Zoom, FaceTime, Teams…) band yoki tizim ruxsat bermagan. Boshqa ilovalarni yoping. ${SYSTEM_HINT}`,
  insecure: "Kamera faqat xavfsiz ulanishda ishlaydi: HTTPS (dev'da http://127.0.0.1 yoki localhost). Sahifani https:// manzil orqali oching.",
  unsupported: "Bu brauzer ilova ichidagi kamerani qo'llab-quvvatlamaydi. Chrome, Safari yoki Edge'ning yangi versiyasidan foydalaning.",
  policy: "Sahifa sozlamasi (Permissions-Policy) kamerani bloklagan — administratorga xabar bering.",
  other: "Kamerani ochib bo'lmadi.",
};

const PERM_LABEL: Record<PermState, { text: string; tone: "neutral" | "success" | "danger" | "info" }> = {
  prompt: { text: "Ruxsat: so'raladi", tone: "info" },
  granted: { text: "Ruxsat: berilgan", tone: "success" },
  denied: { text: "Ruxsat: rad etilgan", tone: "danger" },
  unknown: { text: "Ruxsat: noma'lum", tone: "neutral" },
};

const HOWTO = (
  <ul className="m-0 mt-1 list-disc pl-4 text-xs">
    <li>Kompyuter (Chrome/Edge): manzil satridagi kamera yoki qulf belgisi → «Kamera» → «Ruxsat berish» → «Qayta urinish».</li>
    <li>Android (Chrome): qulf belgisi → «Ruxsatlar» → «Kamera» → «Ruxsat berish».</li>
    <li>iPhone (Safari): «aA» → «Veb-sayt sozlamalari» → «Kamera» → «Ruxsat berish».</li>
    <li>{SYSTEM_HINT}</li>
    <li>Galereya yoki fayldan surat qabul qilinmaydi.</li>
  </ul>
);

async function openStream(facing: Facing): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 } }, audio: false });
  } catch (e) {
    const n = (e as { name?: string })?.name;
    // `ideal` majburiy emas, lekin ba'zi brauzer/qurilmalar cheklov tufayli rad etadi — istalgan kameraga qaytish.
    if (n === "OverconstrainedError" || n === "NotFoundError" || n === "NotReadableError") return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    throw e;
  }
}

export function LiveCamera({
  remaining,
  getFix,
  onCapture,
  onClose,
  disabled = false,
}: {
  /** Yana nechta surat olish mumkin (0 → tugma o'chadi). */
  remaining: number;
  /** Suratga olish momentidagi oxirgi GPS fix. */
  getFix: () => CaptureGps | null;
  onCapture: (blob: Blob, meta: CaptureMeta) => void;
  onClose: () => void;
  disabled?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const openedAt = useRef<number | null>(null);
  const runId = useRef(0);
  const [facing, setFacing] = useState<Facing>("environment");
  const [status, setStatus] = useState<"idle" | "starting" | "live" | "error">("idle");
  const [err, setErr] = useState<CamError | null>(null);
  const [errName, setErrName] = useState<string | null>(null);
  const [perm, setPerm] = useState<PermState>("unknown");
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    runId.current++;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    openedAt.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  // Brauzer ruxsat holati (prompt/granted/denied) — kuzatiladi.
  useEffect(() => {
    let st: PermissionStatus | null = null;
    const upd = () => st && setPerm(st.state as PermState);
    navigator.permissions
      ?.query({ name: "camera" as PermissionName })
      .then((s) => {
        st = s;
        upd();
        s.addEventListener("change", upd);
      })
      .catch(() => setPerm("unknown"));
    return () => st?.removeEventListener("change", upd);
  }, []);

  useEffect(() => () => stopStream(), [stopStream]);

  /** Tugma bosilganda chaqiriladi: getUserMedia birinchi `await` dan OLDIN (user gesture ichida) ishga tushadi. */
  function start(want: Facing) {
    stopStream();
    const id = runId.current;
    setErr(null);
    setErrName(null);
    setNote(null);
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setErr("insecure");
      setStatus("error");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErr("unsupported");
      setStatus("error");
      return;
    }
    setStatus("starting");
    const pending = openStream(want);
    void (async () => {
      let s: MediaStream;
      try {
        s = await pending;
      } catch (e) {
        if (id !== runId.current) return;
        const p = await navigator.permissions?.query({ name: "camera" as PermissionName }).then((x) => x.state as PermState).catch(() => "unknown" as const);
        setPerm(p ?? "unknown");
        setErr(classifyCameraError(e, p ?? "unknown"));
        setErrName((e as { name?: string })?.name ?? null);
        setStatus("error");
        return;
      }
      if (id !== runId.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = s;
      const v = videoRef.current;
      if (v) {
        v.srcObject = s;
        await v.play().catch(() => undefined);
      }
      if (id !== runId.current) return;
      openedAt.current = Date.now();
      setFacing(want);
      setStatus("live");
      setPerm("granted");
      const devs = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
      if (id === runId.current) setMulti(devs.filter((d) => d.kind === "videoinput").length > 1);
    })();
  }

  function close() {
    stopStream();
    setStatus("idle");
    onClose();
  }

  async function shoot() {
    const v = videoRef.current;
    const at = Date.now();
    if (!v || !frameReady(v, openedAt.current, at)) {
      setNote("Kamera hali tayyor emas — bir soniya kuting va qayta bosing.");
      return;
    }
    setBusy(true);
    try {
      const blob = await grabFrame(v);
      onCapture(blob, { source: PHOTO_SOURCE_LIVE, capturedAt: at, gps: getFix() });
      setNote(remaining - 1 > 0 ? `Surat qo'shildi. Yana ${remaining - 1} ta olish mumkin.` : "Surat qo'shildi.");
    } catch {
      setNote("Suratni saqlab bo'lmadi — qayta urinib ko'ring.");
    } finally {
      setBusy(false);
    }
  }

  const pl = PERM_LABEL[perm];
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface-2 p-2" data-testid="live-camera">
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="camera-permission" data-state={perm} className="inline-flex">
          <Badge tone={pl.tone} size="sm" icon="camera">
            {pl.text}
          </Badge>
        </span>
        {status === "idle" && perm !== "granted" ? <span className="text-xs text-muted">«Kamerani yoqish» bosilganda brauzer ruxsat so&apos;raydi — «Ruxsat berish»ni tanlang.</span> : null}
      </div>
      {status === "error" && err ? (
        <Alert tone="danger" title="Kameraga ruxsat bering">
          <span data-testid="camera-error" data-kind={err}>
            {CAMERA_ERROR_TEXT[err]}
            {errName ? <span className="text-subtle">{` (${errName})`}</span> : null}
          </span>
          {err === "denied" || err === "system" || err === "nodevice" || err === "busy" ? HOWTO : null}
        </Alert>
      ) : null}
      <div className={status === "starting" || status === "live" ? "relative overflow-hidden rounded-md bg-black" : "hidden"}>
        <video ref={videoRef} playsInline muted autoPlay aria-label="Kamera ko'rinishi" className="block max-h-[60dvh] w-full object-contain" data-testid="camera-video" />
        {status === "starting" ? <span className="absolute inset-0 grid place-items-center px-3 text-center text-sm text-white">Kamera ochilmoqda… (ruxsat oynasi chiqsa — «Ruxsat berish»)</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status === "live" ? (
          <Button type="button" size="sm" variant="primary" iconLeft="camera" onClick={() => void shoot()} loading={busy} disabled={disabled || busy || remaining <= 0}>
            Suratga olish
          </Button>
        ) : status === "error" ? (
          <Button type="button" size="sm" variant="primary" iconLeft="refresh" onClick={() => start(facing)} disabled={disabled}>
            Qayta urinish
          </Button>
        ) : (
          <Button type="button" size="sm" variant="primary" iconLeft="camera" onClick={() => start(facing)} loading={status === "starting"} disabled={disabled || status === "starting"}>
            Kamerani yoqish
          </Button>
        )}
        {multi && status === "live" ? (
          <Button type="button" size="sm" variant="secondary" iconLeft="refresh" onClick={() => start(facing === "environment" ? "user" : "environment")} disabled={disabled || busy}>
            {facing === "environment" ? "Old kamera" : "Orqa kamera"}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" iconLeft="x" onClick={close}>
          Kamerani yopish
        </Button>
      </div>
      {note ? (
        <p className="m-0 text-xs text-muted" role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
