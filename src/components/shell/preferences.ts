/**
 * UI afzalliklari cookie'lari (DESIGN §1.9): sir emas, httpOnly emas — SSR'da miltillashsiz `<html data-theme lang>` uchun.
 * Nomlar B2 bilan kelishuvda (QUESTIONS: `te_theme`, `te_lang`); `te_sidebar` — F1 (yig'ilgan menyu).
 */
export const THEME_COOKIE = "te_theme";
export const SIDEBAR_COOKIE = "te_sidebar";
export const THEME_STORAGE_KEY = "te-theme";

export type Theme = "light" | "dark";
export const isTheme = (v: unknown): v is Theme => v === "light" || v === "dark";

const YEAR_S = 60 * 60 * 24 * 365;

/** Faqat brauzerda. Qiymat — enum (foydalanuvchi matni emas). */
export function setPrefCookie(name: string, value: string): void {
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${YEAR_S}; SameSite=Lax${secure}`;
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* private mode — cookie yetarli */
  }
  setPrefCookie(THEME_COOKIE, theme);
}
