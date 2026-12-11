"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, formatDateTime, formatFileSize, Select } from "@/components/ui";
import type { VisitFileDto, VisitFilesView } from "@/server/visits";

/*
 * Tashrif fayllari (D-94): foto (≤ 5, JPG/PNG/WebP) va akt skani (≤ 3, PDF/JPG/PNG), ≤ 10 MB. Yuklash — `POST /api/v1/visits/:id/files`
 * (server: hajm, magic bytes, EXIF/GPS tozalash). Ko'rish — faqat sezgir ma'lumot huquqi bilan, har ochish jurnalga yoziladi —
 * shuning uchun avtomatik eskiz yo'q, faqat "Ochish" havolasi.
 */

const KIND_LABEL: Record<VisitFileDto["kind"], string> = { photo: "Foto", act: "Akt" };
const ACCEPT: Record<VisitFileDto["kind"], string> = { photo: "image/jpeg,image/png,image/webp", act: "application/pdf,image/jpeg,image/png" };

type Msg = { tone: "success" | "warning" | "danger"; text: string } | null;

export function VisitFiles({ visitId, data }: { visitId: string; data: VisitFilesView }) {
  const router = useRouter();
  const kinds = (["photo", "act"] as const).filter((k) => data.canAdd[k]);
  const [kind, setKind] = useState<VisitFileDto["kind"]>(kinds[0] ?? "photo");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const maxMb = Math.round(data.maxBytes / 1024 / 1024);

  async function upload(f: File) {
    if (f.size > data.maxBytes) return setMsg({ tone: "danger", text: `Fayl ${maxMb} MB dan katta` });
    setBusy(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("file", f);
      const res = await fetch(`/api/v1/visits/${visitId}/files`, { method: "POST", body: fd, headers: { "x-requested-with": "fetch" } });
      const body = (await res.json().catch(() => null)) as { data?: VisitFileDto & { duplicate?: boolean }; error?: { message?: string } } | null;
      if (!res.ok) setMsg({ tone: "danger", text: res.status === 413 ? `Fayl ${maxMb} MB dan katta` : (body?.error?.message ?? "Faylni yuklab bo'lmadi") });
      else {
        const d = body?.data;
        setMsg(
          d?.takenSuspicious
            ? { tone: "warning", text: `Yuklandi. Foto vaqti (${formatDateTime(d.takenAt!)}) tashrif vaqtidan 48 soatdan ko'p farq qiladi — shubhali deb belgilanadi.` }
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
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(f: VisitFileDto) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/v1/visits/${visitId}/files/${f.id}`, { method: "DELETE", headers: { "x-requested-with": "fetch" } });
      const body = res.ok ? null : ((await res.json().catch(() => null)) as { error?: { message?: string } } | null);
      if (res.ok) {
        setMsg({ tone: "success", text: "Fayl o'chirildi" });
        router.refresh();
      } else setMsg({ tone: "danger", text: body?.error?.message ?? "Faylni o'chirib bo'lmadi" });
    } catch {
      setMsg({ tone: "danger", text: "Internet aloqasi yo'q." });
    } finally {
      setBusy(false);
    }
  }

  const count = (k: VisitFileDto["kind"]) => data.items.filter((x) => x.kind === k).length;

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-xs text-muted">
        {`Foto: ${count("photo")} / ${data.limits.photo} · Akt: ${count("act")} / ${data.limits.act}. `}
        Foto joylashuv (GPS) va qurilma ma&apos;lumotidan tozalanib saqlanadi.
        {data.canView ? " Har bir ochish jurnalga yoziladi." : null}
      </p>
      {data.items.length ? (
        <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-lg border border-line p-0">
          {data.items.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <Badge tone={f.kind === "photo" ? "info" : "neutral"} size="sm">
                {KIND_LABEL[f.kind]}
              </Badge>
              <span className="min-w-0 flex-1 basis-40 truncate text-sm text-fg" title={f.name}>
                {f.name}
              </span>
              <span className="te-num text-xs text-muted">{formatFileSize(f.size)}</span>
              {f.takenAt ? <span className="te-num text-xs text-muted">{`olingan ${formatDateTime(f.takenAt)}`}</span> : null}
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
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted">Fayl biriktirilmagan.</p>
      )}
      {kinds.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm text-fg" htmlFor="visit-file-kind">
            Fayl turi
            <Select id="visit-file-kind" size="sm" value={kind} onChange={(v) => setKind(v as VisitFileDto["kind"])} options={kinds.map((k) => ({ value: k, label: k === "photo" ? "Foto (JPG, PNG, WebP)" : "Akt skani (PDF, JPG, PNG)" }))} disabled={busy} />
          </label>
          <input
            ref={fileRef}
            id="visit-file-input"
            type="file"
            className="sr-only"
            accept={ACCEPT[kind]}
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              if (f) void upload(f);
            }}
          />
          <Button type="button" size="sm" variant="secondary" iconLeft="upload" loading={busy} disabled={busy} onClick={() => fileRef.current?.click()}>
            {`Fayl yuklash (≤ ${maxMb} MB)`}
          </Button>
        </div>
      ) : null}
      {msg ? (
        <Alert tone={msg.tone} role={msg.tone === "danger" ? "alert" : "status"}>
          {msg.text}
        </Alert>
      ) : null}
    </div>
  );
}

