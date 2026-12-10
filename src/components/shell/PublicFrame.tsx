import { cn } from "@/components/ui/cn";
import { LangSwitch } from "./LangSwitch";
import { readUiPrefs } from "./prefs.server";
import { shellStringsFor } from "./strings";
import { ThemeToggle } from "./ThemeToggle";

/*
 * Qobiqsiz ochiq sahifalar ramkasi (/login, /pending, /maintenance — UX §4.1): markazda karta, brend, pastda til + mavzu.
 * Server Component. Mobil (390 px): bitta ustun, to'liq kenglik.
 */
export async function PublicFrame({ children, width = "sm", className }: { children: React.ReactNode; width?: "sm" | "md"; className?: string }) {
  const prefs = await readUiPrefs();
  const s = shellStringsFor(prefs.locale);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg px-4 py-8">
      <main id="te-main" className={cn("w-full rounded-card border border-line bg-surface p-6 shadow-md md:p-8", width === "sm" ? "max-w-[420px]" : "max-w-[560px]", className)}>
        <div className="flex flex-col items-center text-center">
          <span aria-hidden className="grid size-11 place-items-center rounded-xl bg-primary text-base font-bold text-primary-fg">
            TE
          </span>
          <p className="mt-3 text-lg font-semibold text-fg">Tyutor ERP</p>
          <p className="text-sm text-muted">Navoiy davlat universiteti</p>
        </div>
        {children}
      </main>
      <footer className="flex items-center gap-3 text-xs text-muted">
        <LangSwitch value={prefs.locale} label={s.language} />
        <ThemeToggle initial={prefs.theme ?? "light"} labels={{ dark: s.themeDark, light: s.themeLight }} />
      </footer>
    </div>
  );
}
