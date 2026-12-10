"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

type Contact = { phone: string | null; parentPhone: string | null; address: string | null };
type State = { kind: "masked" } | { kind: "loading" } | { kind: "shown"; data: Contact } | { kind: "error"; message: string; requestId?: string };

/**
 * Kontakt (UX §4.4): maskalangan; "Ko'rsatish" → `GET /api/v1/students/:id/contact` (B3, audit `student.contact.view`).
 * Ruxsat (`students.read_sensitive`) yo'q bo'lsa — server bu komponentni chizmaydi ("•••• (ruxsat yo'q)").
 */
export function ContactReveal({ studentId }: { studentId: string }) {
  const [s, set] = useState<State>({ kind: "masked" });

  async function reveal() {
    set({ kind: "loading" });
    try {
      const r = await fetch(`/api/v1/students/${encodeURIComponent(studentId)}/contact`, { headers: { accept: "application/json" }, cache: "no-store" });
      const body: unknown = await r.json().catch(() => null);
      if (!r.ok || !body || typeof body !== "object" || !("data" in body)) {
        const err = body && typeof body === "object" && "error" in body ? (body as { error: { message?: string; requestId?: string } }).error : null;
        set({ kind: "error", message: err?.message ?? (r.status === 404 ? "Kontakt xizmati hali ulanmagan." : "Kontaktni yuklab bo'lmadi."), requestId: err?.requestId ?? r.headers.get("x-request-id") ?? undefined });
        return;
      }
      set({ kind: "shown", data: (body as { data: Contact }).data });
    } catch {
      set({ kind: "error", message: "Internet aloqasi yo'q." });
    }
  }

  const row = (label: string, v: string | null | undefined) => (
    <div className="flex justify-between gap-4 py-1.5">
      <dt className="text-muted">{label}</dt>
      <dd className="te-num text-right text-fg">{v ?? "—"}</dd>
    </div>
  );

  if (s.kind === "shown") {
    return (
      <dl className="divide-y divide-line-subtle text-sm">
        {row("Telefon", s.data.phone)}
        {row("Ota-ona telefoni", s.data.parentPhone)}
        {row("Manzil", s.data.address)}
      </dl>
    );
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <dl className="divide-y divide-line-subtle">
        {row("Telefon", "+998 •• ••• •• ••")}
        {row("Ota-ona telefoni", "+998 •• ••• •• ••")}
        {row("Manzil", "••••")}
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" iconLeft="eye" loading={s.kind === "loading"} onClick={reveal}>
          Kontaktni ko&apos;rsatish
        </Button>
        <span className="text-xs text-subtle">Ko&apos;rish jurnalga yoziladi</span>
      </div>
      {s.kind === "error" ? (
        <p role="alert" className="text-xs text-danger-fg">
          {s.message}
          {s.requestId ? <span className="te-num ml-1 text-subtle">ID: {s.requestId}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
