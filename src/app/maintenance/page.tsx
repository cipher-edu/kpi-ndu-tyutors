import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/ui";
import { PublicFrame } from "@/components/shell/PublicFrame";
import { getSession, type SessionContext } from "@/server/auth";

export const metadata: Metadata = { title: "Texnik ishlar" };
export const dynamic = "force-dynamic";

/*
 * /maintenance (UX §4.1.3, §3.2 "Maintenance (503)"). Middleware (B2) `MAINTENANCE_MODE=1` da sahifalarni shu yerga yuboradi.
 * Avtomatik yangilanish 60 s — `<meta http-equiv="refresh">` (JS'siz; React 19 `<head>` ga ko'taradi).
 * Taxminiy tugash vaqti — `app_settings.maintenance.until` (B2/B3 servisi Sprint 3) bo'lguncha `?until=HH:MM` ixtiyoriy.
 * Superadmin uchun "Boshqaruvga o'tish".
 */

async function sessionOrNull(): Promise<SessionContext | null> {
  try {
    return await getSession();
  } catch {
    return null; // maintenance paytida DB mavjud bo'lmasligi mumkin
  }
}

export default async function MaintenancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const untilRaw = typeof sp.until === "string" ? sp.until : "";
  const until = /^([01]\d|2[0-3]):[0-5]\d$/.test(untilRaw) ? untilRaw : null;
  const s = await sessionOrNull();
  const isSuperadmin = !!s?.grants.some((g) => g.role === "superadmin");

  return (
    <PublicFrame width="md">
      <meta httpEquiv="refresh" content="60" />
      {isSuperadmin ? (
        <p className="mt-4 text-center text-sm">
          <Link href="/settings/features" className="font-medium text-link underline-offset-2 hover:underline">
            Boshqaruvga o&apos;tish
          </Link>
        </p>
      ) : null}
      <div className="mt-6 flex flex-col items-center text-center">
        <span aria-hidden className="grid size-12 place-items-center rounded-full bg-warning-soft text-warning-fg">
          <Icon name="settings" size={22} />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-fg">Texnik ishlar</h1>
        <p className="mt-3 text-sm text-muted">
          Tizimda texnik ishlar olib borilmoqda.{until ? ` Taxminan ${until} gacha.` : ""} Noqulaylik uchun uzr so&apos;raymiz.
        </p>
        <p className="mt-2 text-xs text-subtle">Sahifa avtomatik yangilanadi (har 60 soniyada).</p>
        <Link href="/" prefetch={false} className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-link hover:underline">
          <Icon name="refresh" size={14} />
          Hozir tekshirish
        </Link>
      </div>
    </PublicFrame>
  );
}
