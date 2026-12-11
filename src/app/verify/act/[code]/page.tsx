import type { Metadata } from "next";
import { verifyAct } from "@/server/visits";
import { formatDate } from "@/components/ui";

export const metadata: Metadata = { title: "Akt tekshiruvi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * `/verify/act/[code]` (D-126) — OCHIQ (login talab qilinmaydi, middleware `/verify/`): tashrif akti QR kodi tekshiruvi.
 * Faqat akt raqami, sana, holat ("haqiqiy"/"bekor") va fakultet — talaba/tyutor PII'si YO'Q. Kod HMAC imzoli (taxmin qilib
 * bo'lmaydi); imzo noto'g'ri yoki akt yo'q → bir xil "topilmadi" javobi.
 */
export default async function VerifyActPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const r = await verifyAct(decodeURIComponent(code)).catch(() => null);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <p className="text-center text-xs font-semibold uppercase tracking-wide text-muted">Tyutor ERP · hujjat tekshiruvi</p>
      {r ? (
        <section className={`rounded-xl border-2 p-5 ${r.status === "valid" ? "border-success bg-success-soft" : "border-danger bg-danger-soft"}`} data-testid="verify-result" data-status={r.status}>
          <h1 className="m-0 text-center text-2xl font-bold text-fg">{r.status === "valid" ? "Haqiqiy" : "Bekor qilingan"}</h1>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Hujjat</dt>
            <dd className="m-0 text-fg">Talaba yashash joyiga tashrif akti</dd>
            <dt className="text-muted">Akt raqami</dt>
            <dd className="te-num m-0 font-semibold text-fg" data-testid="verify-number">
              {r.number}
            </dd>
            <dt className="text-muted">Tashrif sanasi</dt>
            <dd className="te-num m-0 text-fg">{r.date ? formatDate(r.date) : "—"}</dd>
            <dt className="text-muted">Fakultet</dt>
            <dd className="m-0 text-fg">{r.facultyName ?? "—"}</dd>
          </dl>
          {r.status !== "valid" ? <p className="mt-3 text-xs text-fg">Tashrif rad etilgan yoki bekor qilingan — akt kuchga ega emas.</p> : null}
        </section>
      ) : (
        <section className="rounded-xl border-2 border-danger bg-danger-soft p-5" data-testid="verify-result" data-status="not_found">
          <h1 className="m-0 text-center text-xl font-bold text-fg">Akt topilmadi</h1>
          <p className="mt-2 text-center text-sm text-fg">QR kod noto&apos;g&apos;ri yoki hujjat soxta.</p>
        </section>
      )}
      <p className="text-center text-xs text-subtle">Shaxsiy ma&apos;lumotlar ko&apos;rsatilmaydi.</p>
    </main>
  );
}
