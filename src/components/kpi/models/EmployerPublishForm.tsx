"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, cn, controlClasses } from "@/components/ui";

/*
 * D-123: ish beruvchi modeli versiyasini nashr qilish — ichki buyruq №, sanasi, tasdiqlagan (lavozim, F.I.O.) va buyruq fayli
 * (PDF ≤ 5 MB) MAJBURIY. Fayl 1 MB'dan katta bo'lishi mumkinligi uchun Server Action emas, multipart API (`/api/v1/kpi/models/versions/:id/publish`).
 */
const MAX = 5 * 1024 * 1024;
const input = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");

function F({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-1 text-xs text-muted", className)}>
      <span className="font-medium text-fg">{label}</span>
      {children}
      {hint ? <span className="text-2xs text-subtle">{hint}</span> : null}
    </label>
  );
}

export function EmployerPublishForm({ versionId, versionNo, back, maxDate, disabled }: { versionId: string; versionNo: number; back: string; maxDate: string; disabled: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const f = fd.get("docFile");
    if (!(f instanceof File) || f.size === 0) return setErr("Buyruq fayli (PDF) majburiy");
    if (f.size > MAX) return setErr("Buyruq fayli 5 MB dan katta");
    if (!window.confirm(`v${versionNo} nashr qilinsinmi? Nashrdan keyin versiya o'zgarmaydi.`)) return;
    setPending(true);
    setErr(null);
    try {
      const res = await fetch(`/api/v1/kpi/models/versions/${versionId}/publish`, { method: "POST", body: fd, headers: { "x-requested-with": "fetch" } });
      const body = (await res.json().catch(() => null)) as { data?: { modelHash?: string }; error?: { message?: string; fields?: Record<string, string> } } | null;
      if (!res.ok) {
        const fields = Object.values(body?.error?.fields ?? {});
        setErr([body?.error?.message ?? "Nashr qilib bo'lmadi", ...fields].filter((x, i, a) => x && a.indexOf(x) === i).join(" — "));
        return;
      }
      const sep = back.includes("?") ? "&" : "?";
      router.push(`${back}${sep}ok=${encodeURIComponent(`Versiya nashr qilindi (hash ${(body?.data?.modelHash ?? "").slice(0, 8)}). Endi u o'zgarmaydi; davrga KPI → Davrlar sahifasida biriktiring.`)}`);
      router.refresh();
    } catch {
      setErr("Internet aloqasi yo'q. Qayta urinib ko'ring.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="employer-publish">
      <F label="Ichki buyruq №">
        <input name="docNumber" required maxLength={40} className={input} />
      </F>
      <F label="Buyruq sanasi">
        <input name="docDate" type="date" required max={maxDate} className={input} />
      </F>
      <F label="Kuchga kirish sanasi" hint="bo'sh — buyruq sanasi">
        <input name="effectiveFrom" type="date" className={input} />
      </F>
      <F label="Tasdiqlagan: lavozim" hint="masalan: Rektor">
        <input name="approverPosition" required minLength={3} maxLength={120} className={input} />
      </F>
      <F label="Tasdiqlagan: F.I.O." className="sm:col-span-2">
        <input name="approverName" required minLength={5} maxLength={120} className={input} />
      </F>
      <F label="Buyruq fayli (PDF, ≤ 5 MB)" className="sm:col-span-2">
        <input name="docFile" type="file" required accept="application/pdf,.pdf" className={cn(input, "py-1.5")} />
      </F>
      {err ? (
        <div className="sm:col-span-2 lg:col-span-4">
          <Alert tone="danger" title="Nashr qilinmadi">{err}</Alert>
        </div>
      ) : null}
      <div className="sm:col-span-2 lg:col-span-4">
        <Button type="submit" variant="primary" iconLeft="check" loading={pending} disabled={disabled || pending}>
          Nashr qilish
        </Button>
      </div>
    </form>
  );
}
