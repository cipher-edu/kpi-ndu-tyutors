"use client";

import { useEffect, useRef, useState } from "react";
import { Badge, Button, formatFileSize } from "@/components/ui";
import { readTakenAt, resizePhoto } from "./photo.client";

/*
 * D-118: tashrif formasining o'zida suratlar (kamera, 1–5, klientda ≤ 2048 px JPEG 0.85 + preview) va akt (PDF/JPG/PNG, 0–3).
 * Fayllar tashrif yaratilgandan KEYIN `POST /api/v1/visits/:id/files` bilan birma-bir yuklanadi (VisitForm); har birining holati
 * shu ro'yxatda — xato bo'lganini qayta yuklash mumkin.
 */

export type PendingFile = {
  key: string;
  kind: "photo" | "act";
  name: string;
  blob: Blob;
  preview: string | null;
  takenAt: string | null;
  status: "ready" | "uploading" | "done" | "error";
  error?: string;
};

export const PHOTO_LIMIT = 5;
export const ACT_LIMIT = 3;
const ACT_ACCEPT = "application/pdf,image/jpeg,image/png";

let seq = 0;
const nextKey = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`;

export function VisitFormFiles({
  files,
  setFiles,
  photoRequired,
  maxBytes,
  disabled,
  error,
}: {
  files: PendingFile[];
  setFiles: React.Dispatch<React.SetStateAction<PendingFile[]>>;
  photoRequired: boolean;
  maxBytes: number;
  disabled: boolean;
  error?: string;
}) {
  const photoRef = useRef<HTMLInputElement>(null);
  const actRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const photos = files.filter((f) => f.kind === "photo");
  const acts = files.filter((f) => f.kind === "act");
  const maxMb = Math.round(maxBytes / 1024 / 1024);

  // Preview URL'larni bo'shatish (unmount).
  const latest = useRef(files);
  latest.current = files;
  useEffect(() => () => latest.current.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []);

  async function addPhotos(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setNote(null);
    const room = PHOTO_LIMIT - photos.length;
    const picked = [...list].slice(0, Math.max(0, room));
    const msgs: string[] = [];
    if (list.length > room) msgs.push(`Ko'pi bilan ${PHOTO_LIMIT} ta surat — ortiqchasi qo'shilmadi.`);
    const added: PendingFile[] = [];
    for (const f of picked) {
      try {
        const [takenAt, blob] = await Promise.all([readTakenAt(f), resizePhoto(f)]);
        if (blob.size > maxBytes) throw new Error("size");
        added.push({ key: nextKey(), kind: "photo", name: `${(f.name || "surat").replace(/\.[^.]+$/, "")}.jpg`, blob, preview: URL.createObjectURL(blob), takenAt, status: "ready" });
      } catch {
        msgs.push(`"${f.name}" rasmini o'qib bo'lmadi (format qo'llab-quvvatlanmaydi).`);
      }
    }
    setFiles((cur) => [...cur, ...added]);
    setNote(msgs.join(" ") || null);
    setBusy(false);
    if (photoRef.current) photoRef.current.value = "";
  }

  function addActs(list: FileList | null) {
    if (!list?.length) return;
    const room = ACT_LIMIT - acts.length;
    const msgs: string[] = [];
    if (list.length > room) msgs.push(`Ko'pi bilan ${ACT_LIMIT} ta akt fayli.`);
    const added: PendingFile[] = [];
    for (const f of [...list].slice(0, Math.max(0, room))) {
      if (f.size > maxBytes) {
        msgs.push(`"${f.name}" ${maxMb} MB dan katta.`);
        continue;
      }
      added.push({ key: nextKey(), kind: "act", name: f.name, blob: f, preview: null, takenAt: null, status: "ready" });
    }
    setFiles((cur) => [...cur, ...added]);
    setNote(msgs.join(" ") || null);
    if (actRef.current) actRef.current.value = "";
  }

  function remove(key: string) {
    setFiles((cur) => {
      const f = cur.find((x) => x.key === key);
      if (f?.preview) URL.revokeObjectURL(f.preview);
      return cur.filter((x) => x.key !== key);
    });
  }

  const statusBadge = (f: PendingFile) =>
    f.status === "done" ? (
      <Badge tone="success" size="sm" icon="check">Yuklandi</Badge>
    ) : f.status === "uploading" ? (
      <Badge tone="info" size="sm">Yuklanmoqda…</Badge>
    ) : f.status === "error" ? (
      <Badge tone="danger" size="sm" icon="alert">Xato</Badge>
    ) : null;

  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-lg border border-line p-3" aria-describedby={error ? "visit-files-err" : undefined} data-testid="visit-files">
      <legend className="px-1 text-sm font-medium text-fg">
        Suratlar {photoRequired ? <span className="text-xs font-normal text-danger-fg">(kamida 1 ta, majburiy)</span> : <span className="text-xs font-normal text-subtle">(ixtiyoriy)</span>}
      </legend>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={photoRef}
          id="visit-photos"
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="sr-only"
          aria-label="Suratlar (kamera)"
          disabled={disabled || busy || photos.length >= PHOTO_LIMIT}
          onChange={(e) => void addPhotos(e.currentTarget.files)}
        />
        <Button type="button" size="sm" variant="secondary" iconLeft="upload" loading={busy} disabled={disabled || busy || photos.length >= PHOTO_LIMIT} onClick={() => photoRef.current?.click()}>
          Surat olish
        </Button>
        <span className="te-num text-xs text-muted">{`${photos.length} / ${PHOTO_LIMIT} · kichraytiriladi (≤ 2048 px), joylashuv/EXIF serverda tozalanadi`}</span>
      </div>
      {photos.length ? (
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-5">
          {photos.map((f, i) => (
            <li key={f.key} className="relative flex flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- blob: preview */}
              <img src={f.preview ?? ""} alt={`Surat ${i + 1}`} className="aspect-square w-full rounded-md border border-line object-cover" />
              <span className="flex flex-wrap items-center gap-1">
                <span className="te-num text-[11px] text-muted">{formatFileSize(f.blob.size)}</span>
                {statusBadge(f)}
              </span>
              {f.error ? <span className="text-[11px] text-danger-fg">{f.error}</span> : null}
              {f.status === "ready" || f.status === "error" ? (
                <Button type="button" size="xs" variant="danger-ghost" onClick={() => remove(f.key)} disabled={disabled} aria-label={`Surat ${i + 1} ni olib tashlash`}>
                  Olib tashlash
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <input ref={actRef} id="visit-acts" type="file" accept={ACT_ACCEPT} multiple className="sr-only" aria-label="Akt fayli" disabled={disabled || acts.length >= ACT_LIMIT} onChange={(e) => addActs(e.currentTarget.files)} />
          <Button type="button" size="sm" variant="ghost" iconLeft="upload" disabled={disabled || acts.length >= ACT_LIMIT} onClick={() => actRef.current?.click()}>
            Akt qo&apos;shish
          </Button>
          <span className="te-num text-xs text-muted">{`ixtiyoriy · PDF, JPG, PNG · ${acts.length} / ${ACT_LIMIT} · ≤ ${maxMb} MB`}</span>
        </div>
        {acts.length ? (
          <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-lg border border-line p-0">
            {acts.map((f) => (
              <li key={f.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 basis-40 truncate text-sm text-fg" title={f.name}>
                  {f.name}
                </span>
                <span className="te-num text-xs text-muted">{formatFileSize(f.blob.size)}</span>
                {statusBadge(f)}
                {f.error ? <span className="basis-full text-xs text-danger-fg">{f.error}</span> : null}
                {f.status === "ready" || f.status === "error" ? (
                  <Button type="button" size="xs" variant="danger-ghost" onClick={() => remove(f.key)} disabled={disabled} aria-label={`${f.name} ni olib tashlash`}>
                    Olib tashlash
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {note ? <p className="m-0 text-xs text-warning-fg" role="status">{note}</p> : null}
      {error ? (
        <p id="visit-files-err" className="m-0 text-xs text-danger-fg" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
