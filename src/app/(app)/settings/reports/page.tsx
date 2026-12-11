import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { getOfficialSettings } from "@/server/reports";
import { Alert, buttonClasses, cn, controlClasses, PageHeader } from "@/components/ui";
import { saveOfficialSettingsAction } from "./actions";

export const metadata: Metadata = { title: "Hisobot rekvizitlari" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const MAX_SIGNERS = 4;

/**
 * Sozlamalar → Hisobot rekvizitlari (D-122): vazirlik shaklidagi hisobotlar sarlavhasidagi universitet nomi va pastidagi
 * imzo joylari (lavozim + F.I.O.). Qiymat `app_settings['reports.official']`, o'zgarish auditga yoziladi.
 */
export default async function ReportsSettingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePageUser("settings.manage", "/settings/reports");
  const sp = await searchParams;
  const s = await getOfficialSettings();
  const err = typeof sp.err === "string" ? sp.err : null;
  const ok = sp.ok === "1";
  const input = cn(controlClasses, "h-9 w-full px-2.5 text-sm text-fg");
  const rows = Array.from({ length: MAX_SIGNERS }, (_, i) => s.signers[i] ?? { position: "", name: "" });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Hisobot rekvizitlari"
        description="Vazirlik shaklidagi hisobotlar (XLSX va PDF/chop etish) sarlavhasi va imzo joylari. O'zgarish darhol kuchga kiradi va audit jurnaliga yoziladi."
      />
      {ok ? (
        <Alert tone="success" role="status">
          Saqlandi.
        </Alert>
      ) : null}
      {err ? <Alert tone="danger">{err}</Alert> : null}
      <form action={saveOfficialSettingsAction} className="flex max-w-3xl flex-col gap-5 rounded-card border border-line bg-surface p-4 md:p-5">
        <label className="flex flex-col gap-1 text-sm font-medium text-fg">
          Universitet nomi (hisobot sarlavhasida)
          <input name="university" defaultValue={s.university} required minLength={3} maxLength={200} className={input} />
        </label>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium text-fg">Imzo joylari (yuqoridan pastga tartibda, ko&apos;pi bilan {MAX_SIGNERS} ta)</legend>
          <p className="text-xs text-muted">Bo&apos;sh qoldirilgan qator hisobga olinmaydi. F.I.O. bo&apos;sh bo&apos;lsa hujjatda &quot;(F.I.O.)&quot; joyi qoldiriladi.</p>
          {rows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <label className="flex flex-col gap-1 text-xs text-muted">
                {i + 1}. Lavozim nomi
                <input name={`position${i}`} defaultValue={r.position} maxLength={160} className={input} placeholder={i === 0 ? "Tyutorlar bo'limi boshlig'i" : i === 1 ? "Prorektor" : ""} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                F.I.O. (ixtiyoriy)
                <input name={`name${i}`} defaultValue={r.name} maxLength={120} className={input} />
              </label>
            </div>
          ))}
        </fieldset>
        <div>
          <button type="submit" className={buttonClasses({ variant: "primary", size: "sm" })}>
            Saqlash
          </button>
        </div>
      </form>
    </div>
  );
}
