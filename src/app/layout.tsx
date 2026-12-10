import type { Metadata, Viewport } from "next";
import { ThemeSync } from "@/components/shell/ThemeSync";
import { readUiPrefs } from "@/components/shell/prefs.server";
import { UiStringsProvider } from "@/components/ui/i18n";
import { htmlLang } from "@/components/ui/strings";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Tyutor ERP", template: "%s · Tyutor ERP" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/**
 * Root layout (F1): `<html lang data-theme>` serverda cookie'dan (DESIGN §1.9) — miltillashsiz.
 * Cookie yo'q bo'lsa `ThemeSync` (localStorage → prefers-color-scheme).
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const prefs = await readUiPrefs();
  return (
    <html lang={htmlLang(prefs.locale)} data-theme={prefs.theme ?? "light"} style={{ colorScheme: prefs.theme ?? "light" }} suppressHydrationWarning>
      <body>
        <UiStringsProvider locale={prefs.locale}>{children}</UiStringsProvider>
        {prefs.theme ? null : <ThemeSync />}
      </body>
    </html>
  );
}
