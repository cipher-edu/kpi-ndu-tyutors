import "server-only";
import { cookies } from "next/headers";
import { isLocale, LANG_COOKIE, type Locale } from "@/components/ui/strings";
import { isTheme, SIDEBAR_COOKIE, THEME_COOKIE, type Theme } from "./preferences";

export type UiPrefs = {
  locale: Locale;
  /** null — cookie yo'q (birinchi tashrif): `ThemeSync` brauzerda aniqlaydi */
  theme: Theme | null;
  sidebarCollapsed: boolean;
};

/** Root va (app) layout: `te_lang`, `te_theme`, `te_sidebar` cookie'lari (validatsiya — enum). */
export async function readUiPrefs(): Promise<UiPrefs> {
  const jar = await cookies();
  const lang = jar.get(LANG_COOKIE)?.value;
  const theme = jar.get(THEME_COOKIE)?.value;
  return {
    locale: isLocale(lang) ? lang : "uz",
    theme: isTheme(theme) ? theme : null,
    sidebarCollapsed: jar.get(SIDEBAR_COOKIE)?.value === "1",
  };
}
