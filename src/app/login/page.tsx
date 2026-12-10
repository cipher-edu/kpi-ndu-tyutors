import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui";
import { PublicFrame } from "@/components/shell/PublicFrame";
import { safeNextPath } from "@/server/auth";
import { HemisLoginButton } from "./HemisLoginButton";
import { LOGIN_ERROR_TEXT, rateText, type LoginErrorCode } from "./messages";
import { TutorLoginForm } from "./TutorLoginForm";

export const metadata: Metadata = { title: "Kirish" };

/*
 * Kirish (UX §4.1.1): HEMIS OAuth — asosiy (to'liq sahifa o'tishi), tyutor login/parol — zaxira (disclosure).
 * `?error=` enum (ARCHITECTURE §4.6) → o'zbekcha matn; noma'lum kod e'tiborsiz. `?next=` faqat ichki yo'l (B2 `safeNextPath`).
 * `?method=tutor` — parol formasi ochiq holda.
 */

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const code = one(sp.error) as LoginErrorCode | undefined;
  if (code === "not_participant") redirect("/pending?reason=not_participant");
  const err = code && Object.prototype.hasOwnProperty.call(LOGIN_ERROR_TEXT, code) ? LOGIN_ERROR_TEXT[code as Exclude<LoginErrorCode, "not_participant">] : undefined;
  const retryMin = Number(one(sp.retry));
  const errText = code === "rate" && Number.isInteger(retryMin) && retryMin > 0 && retryMin < 1440 ? rateText(retryMin) : err?.text;
  const next = safeNextPath(one(sp.next), "");
  const startHref = `/api/auth/hemis/employee/start${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <PublicFrame>
      <h1 className="mt-6 text-xl font-semibold text-fg">Tizimga kirish</h1>
      {err ? (
        <Alert tone={err.tone} role="alert" className="mt-4">
          {errText}
        </Alert>
      ) : null}
      <HemisLoginButton href={startHref} label={err?.retry ? "Qayta urinish — HEMIS orqali kirish" : undefined} className="mt-5" />
      <p className="mt-2 text-center text-xs text-subtle">hemis.nspi.uz sahifasiga o&apos;tasiz</p>
      <TutorLoginForm next={next} hemisHref={startHref} defaultOpen={one(sp.method) === "tutor"} />
      <p className="mt-6 border-t border-line pt-4 text-xs text-muted">
        Xodimlar (rahbariyat, komissiya, dekanat) — HEMIS orqali. Tyutorlar ham HEMIS orqali kirishi tavsiya etiladi.
      </p>
    </PublicFrame>
  );
}
