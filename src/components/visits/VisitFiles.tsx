"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, formatDateTime, formatFileSize, formatNumber } from "@/components/ui";
import type { VisitFileDto, VisitFilesView } from "@/server/visits";
import { LiveCamera } from "./LiveCamera";
import { appendCapture, type CaptureGps, type CaptureMeta } from "./photo.client";
import { useGpsFix } from "./VisitGeo";

/*
 * Tashrif fayllari (D-94): foto (≤ 5) va akt skani (≤ 3, PDF/JPG/PNG), ≤ 10 MB. Yuklash — `POST /api/v1/visits/:id/files`
 * (server: hajm, magic bytes, EXIF/GPS tozalash). Ko'rish — faqat sezgir ma'lumot huquqi bilan, har ochish jurnalga yoziladi —
 * shuning uchun avtomatik eskiz yo'q, faqat "Ochish" havolasi.
 * D-119: foto FAQAT ilova ichidagi jonli kameradan (`LiveCamera`, galereya/fayl yo'q) + sahifa bergan bir martalik `captureToken`;
 * akt — fayldan (ixtiyoriy hujjat, "surat" hisoblanmaydi). Suratlar yonida "Jonli kamera · HH:MM · ±m" belgisi.
 */

const KIND_LABEL: Record<VisitFileDto["kind"], string> = { photo: "Foto", act: "Akt" };
const ACT_ACCEPT = "application/pdf,image/jpeg,image/png";

type Msg = { tone: "success" | "warning" | "danger"; text: string } | null;

/** "Jonli kamera · 14:05 · ±12 m" — D-119 belgisi (eski yozuvlarda yo'q). */
export function liveCameraLabel(f: Pick<VisitFileDto, "source" | "takenAt" | "captureAccuracyM">): string | null {
  if (f.source !== "live_camera") return null;
  const parts = ["Jonli kamera"];
  if (f.takenAt) parts.push(formatDateTime(f.takenAt).slice(-5));
  if (f.captureAccuracyM != null) parts.push(`±${formatNumber(f.captureAccuracyM)} m`);
  return parts.join(" · ");
}

export function VisitFiles({ visitId, data, captureToken = null }: { visitId: string; data: VisitFilesView; captureToken?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [camOpen, setCamOpen] = useState(false);
  const actRef = useRef<HTMLInputElement>(null);
  const maxMb = Math.round(data.maxBytes / 1024 / 1024);
  const gps = useGpsFix();
  const fixRef = useRef<CaptureGps | null>(null);
  useEffect(() => {
    const f = gps.state.fix;
    fixRef.current = f ? { lat: f.lat, lng: f.lng, accuracy: f.accuracy } : null;
  }, [gps.state.fix]);
  const getFix = useCallback(() => fixRef.current, []);
  const count = (k: VisitFileDto["kind"]) => data.items.filter((x) => x.kind === k).length;
  const photoRoom = data.limits.photo - count("photo");
  const canPhoto = data.canAdd.photo && !!captureToken && photoRoom > 0;

  async function send(kind: VisitFileDto["kind"], blob: Blob, name: string, capture: CaptureMeta | null) {
    if (blob.size > data.maxBytes) return setMsg({ tone: "danger", text: `Fayl ${maxMb} MB dan katta` });
    setBusy(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("file", blob, name);
      if (capture) appendCapture(fd, capture, captureToken);
      const res = await fetch(`/api/v1/visits/${visitId}/files`, { method: "POST", body: fd, headers: { "x-requested-with": "fetch" } });
      const body = (await res.json().catch(() => null)) as { data?: VisitFileDto & { duplicate?: boolean }; error?: { message?: string } } | null;
      if (!res.ok) setMsg({ tone: "danger", text: res.status === 413 ? `Fayl ${maxMb} MB dan katta` : (body?.error?.message ?? "Faylni yuklab bo'lmadi") });
      else {
        const d = body?.data;
        setMsg(
          d?.captureFlags.includes("photo_far")
            ? { tone: "warning", text: `Yuklandi. Surat tashrif nuqtasidan ~${formatNumber(d.captureDistanceM ?? 0)} m uzoqda olingan — shubhali deb belgilanadi.` }
            : d?.duplicate
              ? { tone: "warning", text: "Yuklandi. Diqqat: xuddi shu fayl tizimda boshqa foydalanuvchida ham bor." }
              : { tone: "success", text: `${KIND_LABEL[kind]} yuklandi` },
        );
        router.refresh();
      }
    } catch {
      setMsg({ tone: "danger", text: "Internet aloqasi yo'q. Fayl yuklanmadi." });
    } finally {
      setBusy(false);
      if (actRef.current) actRef.current.value = "";
    }
  }

  async function remove(f: VisitFileDto) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/v1/visits/${visitId}/files/${f.id}`, { method: "DELETE", headers: { "x-requested-with": "fetch" } });
      const body = res.ok ? null : ((await res.json().catch(() => null)) as { error?: { message?: string } } | null);
      if (res.ok) {
        setMsg({ tone: "success", text: "Fayl savatga o'tkazildi (Savat sahifasidan tiklash mumkin)" });
        router.refresh();
      } else setMsg({ tone: "danger", text: body?.error?.message ?? "Faylni o'chirib bo'lmadi" });
    } catch {
      setMsg({ tone: "danger", text: "Internet aloqasi yo'q." });
    } finally {
      setBusy(false);
    }
  }

  function openCamera() {
    setCamOpen(true);
    gps.start();
  }
  function closeCamera() {
    setCamOpen(false);
    gps.stop();
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-xs text-muted">
        {`Foto: ${count("photo")} / ${data.limits.photo} · Akt: ${count("act")} / ${data.limits.act}. `}
        Suratlar faqat ilova ichidagi jonli kameradan olinadi; fayl joylashuv (GPS) va qurilma ma&apos;lumotidan tozalanib saqlanadi.
        {data.canView ? " Har bir ochish jurnalga yoziladi." : null}
      </p>
      {data.items.length ? (
        <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-lg border border-line p-0">
          {data.items.map((f) => {
            const live = liveCameraLabel(f);
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <Badge tone={f.kind === "photo" ? "info" : "neutral"} size="sm">
                  {KIND_LABEL[f.kind]}
                </Badge>
                <span className="min-w-0 flex-1 basis-40 truncate text-sm text-fg" title={f.name}>
                  {f.name}
                </span>
                <span className="te-num text-xs text-muted">{formatFileSize(f.size)}</span>
                {live ? (
                  <span data-testid="live-camera-badge" className="inline-flex">
                    <Badge tone="success" size="sm" icon="camera">
                      {live}
                    </Badge>
                  </span>
                ) : f.takenAt ? (
                  <span className="te-num text-xs text-muted">{`olingan ${formatDateTime(f.takenAt)}`}</span>
                ) : null}
                {f.captureFlags.includes("photo_far") ? (
                  <Badge tone="warning" size="sm" icon="alert">
                    {`Shubhali: surat boshqa joyda${f.captureDistanceM != null ? ` (~${formatNumber(f.captureDistanceM)} m)` : ""}`}
                  </Badge>
                ) : f.captureFlags.includes("photo_no_gps") ? (
                  <Badge tone="warning" size="sm" icon="alert">
                    Surat GPS&apos;siz olingan
                  </Badge>
                ) : null}
                {f.takenSuspicious ? (
                  <Badge tone="warning" size="sm" icon="alert">
                    Shubhali: vaqt 48 soatdan ko&apos;p farq
                  </Badge>
                ) : null}
                <span className="flex items-center gap-1">
                  {data.canView ? (
                    <a className="rounded px-1.5 py-1 text-sm font-medium text-link hover:underline" href={`/api/v1/visits/${visitId}/files/${f.id}?inline=1`} target="_blank" rel="noopener noreferrer">
                      Ochish
                    </a>
                  ) : null}
                  {data.canDelete[f.kind] ? (
                    <Button type="button" size="xs" variant="danger-ghost" onClick={() => remove(f)} disabled={busy} aria-label={`${f.name} faylini o'chirish`}>
                      O&apos;chirish
                    </Button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted">Fayl biriktirilmagan.</p>
      )}
      {data.deleteBlocked && data.items.length ? (
        <p className="m-0 text-xs text-muted" data-testid="visit-files-locked">
          {data.deleteBlocked}.
        </p>
      ) : null}
      {canPhoto || data.canAdd.act ? (
        <div className="flex flex-wrap items-center gap-2">
          {canPhoto && !camOpen ? (
            <Button type="button" size="sm" variant="secondary" iconLeft="camera" disabled={busy} onClick={openCamera}>
              Suratga olish (kamera)
            </Button>
          ) : null}
          {data.canAdd.act ? (
            <>
              <input
                ref={actRef}
                id="visit-file-input"
                type="file"
                className="sr-only"
                accept={ACT_ACCEPT}
                aria-label="Akt fayli"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  if (f) void send("act", f, f.name, null);
                }}
              />
              <Button type="button" size="sm" variant="ghost" iconLeft="upload" loading={busy} disabled={busy} onClick={() => actRef.current?.click()}>
                {`Akt yuklash (PDF, JPG, PNG ≤ ${maxMb} MB)`}
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {camOpen && canPhoto ? (
        <LiveCamera
          remaining={photoRoom}
          getFix={getFix}
          onCapture={(blob, meta) => void send("photo", blob, `surat-${count("photo") + 1}.jpg`, meta)}
          onClose={closeCamera}
          disabled={busy}
        />
      ) : null}
      {msg ? (
        <Alert tone={msg.tone} role={msg.tone === "danger" ? "alert" : "status"}>
          {msg.text}
        </Alert>
      ) : null}
    </div>
  );
}
