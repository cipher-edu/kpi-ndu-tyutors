import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClasses, Icon } from "@/components/ui";
import { homePathFor, LogoutButton } from "@/components/shell";
import { PublicFrame } from "@/components/shell/PublicFrame";
import { getSession, type SessionContext } from "@/server/auth";
import { PendingPoller } from "./PendingPoller";

export const metadata: Metadata = { title: "Kirish kutilmoqda" };
export const dynamic = "force-dynamic";

/*
 * /pending (UX §4.1.2): 3 holat.
 *  - `pending` — sessiya bor, rol yo'q (B2 `requirePageUser` shu yerga yuboradi). 60 s poll.
 *  - `not_participant` — sessiya yo'q, `?reason=not_participant` (login sahifasi yoki tyutor formasi yo'naltiradi).
 *  - `blocked` — sessiya foydalanuvchisi bloklangan yoki `?reason=blocked`.
 * Faol foydalanuvchi bu sahifaga tushsa — o'z bosh sahifasiga.
 */

async function sessionOrNull(): Promise<SessionContext | null> {
  try {
    return await getSession();
  } catch {
    // B2 sessiya tekshiruvi xatosi (I-… dev DB) — sahifa 500 bermasin, sessiyasiz holat ko'rsatiladi
    return null;
  }
}

const logoutCls = buttonClasses({ variant: "secondary", size: "md" });

export default async function PendingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const reason = typeof sp.reason === "string" ? sp.reason : undefined;
  const s = await sessionOrNull();

  if (s?.user.status === "active") redirect(homePathFor(s.grants));

  const state: "pending" | "not_participant" | "blocked" | null =
    s?.user.status === "pending" ? "pending" : s?.user.status === "blocked" || reason === "blocked" ? "blocked" : reason === "not_participant" ? "not_participant" : null;
  if (!state) redirect("/login");

  return (
    <PublicFrame width="md">
      <div className="mt-6 flex flex-col items-center text-center">
        <span
          aria-hidden
          className={
            state === "pending"
              ? "grid size-12 place-items-center rounded-full bg-info-soft text-info-fg"
              : "grid size-12 place-items-center rounded-full bg-warning-soft text-warning-fg"
          }
        >
          <Icon name={state === "pending" ? "userCheck" : state === "blocked" ? "lock" : "alert"} size={22} />
        </span>

        {state === "pending" && s ? (
          <>
            <h1 className="mt-4 text-xl font-semibold text-fg">So&apos;rovingiz administratorga yuborildi</h1>
            <p className="mt-3 text-sm text-muted">
              Siz HEMIS orqali muvaffaqiyatli kirdingiz: <strong className="text-fg">{s.user.name}</strong>. Tyutor ERP&apos;dan foydalanish uchun
              administrator sizga rol berishi kerak. Rol berilgach, bildirishnoma olasiz va shu sahifani yangilash kifoya.
            </p>
            <p className="mt-2 text-sm text-muted">Shoshilinch bo&apos;lsa: Yoshlar bilan ishlash bo&apos;limiga murojaat qiling.</p>
            <p className="mt-2 text-xs text-subtle" aria-live="polite">
              Sahifa har daqiqada avtomatik tekshiriladi.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <PendingPoller />
              <LogoutButton className={logoutCls}>Chiqish</LogoutButton>
            </div>
          </>
        ) : null}

        {state === "not_participant" ? (
          <>
            <h1 className="mt-4 text-xl font-semibold text-fg">Siz tizim ishtirokchilari ro&apos;yxatida topilmadingiz</h1>
            <p className="mt-3 text-sm text-muted">
              HEMIS akkauntingiz universitet xodimlari ro&apos;yxatiga mos kelmadi yoki hali sinxronlanmagan. Administrator bilan bog&apos;laning va
              HEMIS ID&apos;ingizni ayting (HEMIS profilingizda ko&apos;rsatilgan).
            </p>
            <div className="mt-6">
              <Link href="/login" className={buttonClasses({ variant: "primary" })}>
                Kirish sahifasiga qaytish
              </Link>
            </div>
          </>
        ) : null}

        {state === "blocked" ? (
          <>
            <h1 className="mt-4 text-xl font-semibold text-fg">Akkaunt bloklangan</h1>
            <p className="mt-3 text-sm text-muted">Administrator bilan bog&apos;laning.</p>
            <div className="mt-6">
              {s ? (
                <LogoutButton className={logoutCls}>Chiqish</LogoutButton>
              ) : (
                <Link href="/login" className={logoutCls}>
                  Kirish sahifasiga qaytish
                </Link>
              )}
            </div>
          </>
        ) : null}
      </div>
    </PublicFrame>
  );
}
