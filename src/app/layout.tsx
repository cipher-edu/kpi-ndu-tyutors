import type { Metadata, Viewport } from "next";
import { ThemeSync } from "@/components/shell/ThemeSync";
import { readUiPrefs } from "@/components/shell/prefs.server";
import { UiStringsProvider } from "@/components/ui/i18n";
import { htmlLang } from "@/components/ui/strings";
import { cspNonce } from "@/server/security/nonce";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Tyutor ERP", template: "%s · Tyutor ERP" },
  robots: { index: false, follow: false },
  // D-126: PWA — telefonga o'rnatish (manifest + ikonlar; service worker `PwaRegister` orqali).
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Tyutor", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1e40af" };

/**
 * Root layout (F1): `<html lang data-theme>` serverda cookie'dan (DESIGN §1.9) — miltillashsiz.
 * Cookie yo'q bo'lsa `ThemeSync` (localStorage → prefers-color-scheme).
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // S-W4-01: middleware nonce'i (`x-nonce`) — o'qish butun ilovani dinamik renderga majbur qiladi (statik HTML'dagi
  // nonce'siz skriptlarni `'strict-dynamic'` CSP bloklaydi). Ilovada hozircha o'z inline skripti yo'q; kerak bo'lsa
  // `<Script nonce={nonce}>`. Next freymvork skriptlariga nonce'ni so'rovdagi CSP sarlavhasidan o'zi qo'yadi.
  const [prefs] = await Promise.all([readUiPrefs(), cspNonce()]);
  return (
    <html lang={htmlLang(prefs.locale)} data-theme={prefs.theme ?? "light"} style={{ colorScheme: prefs.theme ?? "light" }} suppressHydrationWarning>
      <body>
        <UiStringsProvider locale={prefs.locale}>{children}</UiStringsProvider>
        {prefs.theme ? null : <ThemeSync />}
      </body>
    </html>
  );
}
